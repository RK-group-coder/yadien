import { randomUUID } from 'node:crypto';
import { api, createMembers, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { OrdersService, PICKUP } from '../src/orders/orders.service';
import { localDate } from '../src/common/time';

/** 館內點餐：預約取餐 */
describe('food pre-orders', () => {
  let t: TestApp;
  let w: World;
  let other: World;
  let memberId: string;
  let shake: string; // 木瓜蛋白飲 150
  let latte: string; // 燕麥拿鐵 110
  let soldOut: string;

  const order = (body: Record<string, unknown>, key = randomUUID(), who = memberId, tenantId = w.tenantId) =>
    api(t, 'POST', '/orders', { tenantId, memberId: who }, body, { 'idempotency-key': key });
  const firstSlot = async () => (await api(t, 'GET', `/branches/${w.branchId}/menu`, { tenantId: w.tenantId })).body.pickup.slots[0] as string;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('FOOD');
    other = await createWorld('FOOD-OTHER');
    [{ memberId }] = await createMembers(w, 1);
    const mk = (name: string, price: number, extra: { available?: boolean; active?: boolean } = {}) =>
      prisma.menuItem.create({ data: { tenantId: w.tenantId, branchId: w.branchId, section: '蛋白飲', name, price, ...extra } });
    shake = (await mk('木瓜蛋白飲', 150)).id;
    latte = (await mk('燕麥拿鐵', 110)).id;
    soldOut = (await mk('售完品', 90, { available: false })).id;
    await mk('下架品', 90, { active: false });
    await prisma.menuItem.create({ data: { tenantId: other.tenantId, branchId: other.branchId, section: 'x', name: '別家的', price: 1 } });
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('pickup slots are aligned, within café hours, and at least prepMinutes away', () => {
    const now = new Date('2026-10-10T05:03:00Z'); // 13:03 Taipei
    const slots = OrdersService.pickupSlots(now, 'Asia/Taipei');
    expect(slots[0].toISOString()).toBe('2026-10-10T05:30:00.000Z'); // 13:30 (13:15 is < 15 min away)
    expect(slots.at(-1)!.toISOString()).toBe('2026-10-11T13:30:00.000Z'); // tomorrow 21:30
    expect(slots).toContainEqual(new Date('2026-10-10T23:00:00.000Z')); // tomorrow 07:00
    for (const s of slots) expect(s.getTime() - now.getTime()).toBeGreaterThanOrEqual(PICKUP.prepMinutes * 60_000);
    // after last pickup: only tomorrow
    expect(OrdersService.pickupSlots(new Date('2026-10-10T13:20:00Z'), 'Asia/Taipei')[0].toISOString()).toBe('2026-10-10T23:00:00.000Z');
  });

  it('GET /branches/:id/menu lists active items of the branch only, sold-out flagged', async () => {
    const r = await api(t, 'GET', `/branches/${w.branchId}/menu`, { tenantId: w.tenantId });
    expect(r.status).toBe(200);
    expect(r.body.items.map((i: any) => i.name).sort()).toEqual(['售完品', '木瓜蛋白飲', '燕麥拿鐵'].sort());
    expect(r.body.items.find((i: any) => i.id === soldOut).available).toBe(false);
    expect(r.body.pickup.slots.length).toBeGreaterThan(0);
    const x = await api(t, 'GET', `/branches/${w.branchId}/menu`, { tenantId: other.tenantId });
    expect(x.status).toBe(404);
  });

  it('places an order with snapshotted prices; a retry with the same key replays it', async () => {
    const pickupAt = await firstSlot();
    const body = { branchId: w.branchId, pickupAt, items: [{ menuItemId: shake, qty: 2 }, { menuItemId: latte, qty: 1 }, { menuItemId: shake, qty: 1 }], note: ' 少冰 ' };
    const key = randomUUID();
    const r = await order(body, key);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'PLACED', pickupAt, note: '少冰', cancellable: true, branch: { id: w.branchId } });
    expect(r.body.pickupCode).toMatch(/^\d{4}$/);
    expect(Number(r.body.total)).toBe(3 * 150 + 110);
    expect(r.body.items.map((i: any) => [i.name, Number(i.unitPrice), i.qty])).toEqual([['木瓜蛋白飲', 150, 3], ['燕麥拿鐵', 110, 1]]);

    const again = await order(body, key);
    expect(again.status).toBe(200);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(again.body.id).toBe(r.body.id);
    expect(await prisma.foodOrder.count({ where: { tenantId: w.tenantId, idempotencyKey: key } })).toBe(1);

    // a later price change does not rewrite the order
    await prisma.menuItem.update({ where: { id: shake, tenantId: w.tenantId }, data: { price: 999 } });
    const mine = await api(t, 'GET', '/me/orders', { tenantId: w.tenantId, memberId });
    expect(Number(mine.body.upcoming.find((o: any) => o.id === r.body.id).total)).toBe(560);
    await prisma.menuItem.update({ where: { id: shake, tenantId: w.tenantId }, data: { price: 150 } });
  });

  it('rejects bad pickup times, sold-out / unknown / other-tenant items', async () => {
    const pickupAt = await firstSlot();
    const off = new Date(new Date(pickupAt).getTime() + 7 * 60_000).toISOString();
    expect((await order({ branchId: w.branchId, pickupAt: off, items: [{ menuItemId: shake, qty: 1 }] })).body.code).toBe('INVALID_PICKUP_TIME');
    const soon = new Date(Date.now() + 60_000).toISOString();
    expect((await order({ branchId: w.branchId, pickupAt: soon, items: [{ menuItemId: shake, qty: 1 }] })).body.code).toBe('INVALID_PICKUP_TIME');
    expect((await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: soldOut, qty: 1 }] })).body.code).toBe('MENU_ITEM_SOLD_OUT');
    expect((await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: randomUUID(), qty: 1 }] })).body.code).toBe('MENU_ITEM_NOT_FOUND');
    const foreign = await prisma.menuItem.findFirst({ where: { tenantId: other.tenantId }, select: { id: true } });
    expect((await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: foreign!.id, qty: 1 }] })).body.code).toBe('MENU_ITEM_NOT_FOUND');
    expect((await order({ branchId: w.branchId, pickupAt, items: [] })).status).toBe(400);
    expect((await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: shake, qty: 0 }] })).status).toBe(400);
    expect((await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: shake, qty: 15 }, { menuItemId: shake, qty: 6 }] })).status).toBe(400);
    // member of another tenant cannot order here
    expect((await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: shake, qty: 1 }] }, randomUUID(), memberId, other.tenantId)).status).toBe(401);
  });

  it('member cancels until prepMinutes before pickup; counter marks ready and picked up', async () => {
    const pickupAt = await firstSlot();
    const a = (await order({ branchId: w.branchId, pickupAt, items: [{ menuItemId: latte, qty: 1 }] })).body;
    const c = await api(t, 'POST', `/orders/${a.id}/cancel`, { tenantId: w.tenantId, memberId });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: 'CANCELLED', cancellable: false });
    expect((await api(t, 'POST', `/orders/${a.id}/cancel`, { tenantId: w.tenantId, memberId })).body.code).toBe('ORDER_NOT_CANCELLABLE');

    // pickup in 10 minutes: past the cancel deadline
    const late = await prisma.foodOrder.create({
      data: { tenantId: w.tenantId, branchId: w.branchId, memberId, pickupAt: new Date(Date.now() + 10 * 60_000), pickupCode: '0420', total: 70, idempotencyKey: randomUUID() },
    });
    expect((await api(t, 'POST', `/orders/${late.id}/cancel`, { tenantId: w.tenantId, memberId })).body.code).toBe('ORDER_CANCEL_DEADLINE_PASSED');

    // another member can't see or cancel it
    const [{ memberId: stranger }] = await createMembers(w, 1);
    expect((await api(t, 'POST', `/orders/${late.id}/cancel`, { tenantId: w.tenantId, memberId: stranger })).status).toBe(404);

    const staff = { tenantId: w.tenantId, staffId: w.staffId };
    expect((await api(t, 'POST', `/admin/orders/${late.id}/ready`, staff)).body.status).toBe('READY');
    expect((await api(t, 'POST', `/admin/orders/${late.id}/ready`, staff)).body.code).toBe('ORDER_STATUS_CONFLICT');
    expect((await api(t, 'POST', `/admin/orders/${late.id}/pick-up`, staff)).body.status).toBe('PICKED_UP');
    expect((await api(t, 'POST', `/admin/orders/${a.id}/pick-up`, staff)).body.code).toBe('ORDER_STATUS_CONFLICT'); // cancelled
    expect((await api(t, 'POST', `/admin/orders/${late.id}/pick-up`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(404);

    const counter = await api(t, 'GET', `/admin/branches/${w.branchId}/orders?date=${localDate(late.pickupAt, 'Asia/Taipei')}`, staff);
    expect(counter.body.find((o: any) => o.id === late.id)).toMatchObject({ status: 'PICKED_UP', member: { name: expect.any(String) } });

    const mine = await api(t, 'GET', '/me/orders', { tenantId: w.tenantId, memberId });
    expect(mine.body.history.map((o: any) => o.id)).toEqual(expect.arrayContaining([a.id, late.id]));
    expect(mine.body.upcoming.map((o: any) => o.id)).not.toContain(late.id);
  });
});
