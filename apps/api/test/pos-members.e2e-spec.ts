import { randomUUID } from 'node:crypto';
import { api, createMembers, createSession, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { addDays, localDate } from '../src/common/time';

const TZ = 'Asia/Taipei';
const dayFromNow = (n: number) => localDate(addDays(new Date(), n), TZ);

/** 角色與帳號、銷售 POS、會員新增／編輯／請假、後台代約. */
describe('accounts, POS, member admin and proxy booking', () => {
  let t: TestApp;
  let w: World;
  let other: World;
  let staff: { tenantId: string; staffId: string };

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('POS');
    other = await createWorld('POS-OTHER');
    staff = { tenantId: w.tenantId, staffId: w.staffId };
    await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: w.coachId, categoryId: w.categoryId } });
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  const sell = (body: Record<string, unknown>, key = randomUUID(), who = staff) => api(t, 'POST', '/admin/sales', who, { branchId: w.branchId, paymentMethod: 'CASH', ...body }, { 'idempotency-key': key });

  it('manages roles and staff accounts; the owner role is locked', async () => {
    const r = await api(t, 'GET', '/admin/roles', staff);
    expect(r.status).toBe(200);
    expect(r.body.permissions.map((p: any) => p.key)).toContain('pos.sell');
    const owner = r.body.roles.find((x: any) => x.owner);
    expect((await api(t, 'PATCH', `/admin/roles/${owner.id}`, staff, { permissions: [] })).body.code).toBe('OWNER_ROLE_LOCKED');

    const desk = await api(t, 'POST', '/admin/roles', staff, { name: '櫃台', permissions: ['pos.sell', 'booking.proxy'] });
    expect(desk.status).toBe(201);
    expect((await api(t, 'POST', '/admin/roles', staff, { name: '櫃台', permissions: [] })).body.code).toBe('ROLE_NAME_TAKEN');
    expect((await api(t, 'POST', '/admin/roles', staff, { name: 'x', permissions: ['root'] })).status).toBe(400);

    const s = await api(t, 'POST', '/admin/staff', staff, { name: '小美', email: 'Mei@Example.com', roleId: desk.body.id, branchIds: [w.branchId] });
    expect(s.status).toBe(201);
    expect(s.body.email).toBe('mei@example.com');
    expect((await api(t, 'POST', '/admin/staff', staff, { name: 'y', email: 'mei@example.com', roleId: desk.body.id, branchIds: [w.branchId] })).body.code).toBe('STAFF_EMAIL_TAKEN');
    const list = await api(t, 'GET', '/admin/staff', staff);
    expect(list.body.staff.find((x: any) => x.id === s.body.id)).toMatchObject({ role: { name: '櫃台' }, branches: [{ id: w.branchId }] });
    expect((await api(t, 'PATCH', `/admin/staff/${w.staffId}`, staff, { active: false })).body.code).toBe('CANNOT_CHANGE_SELF');
    // the desk account can sell but not manage accounts
    const deskWho = { tenantId: w.tenantId, staffId: s.body.id };
    expect((await api(t, 'POST', '/admin/roles', deskWho, { name: 'z', permissions: [] })).status).toBe(403);
    expect((await api(t, 'GET', '/admin/roles', { tenantId: other.tenantId, staffId: other.staffId })).body.roles.map((x: any) => x.name)).not.toContain('櫃台');
  });

  it('sells products, credits (→ wallet) and a monthly plan (→ membership) in one checkout', async () => {
    const cat = await api(t, 'POST', '/admin/product-categories', staff, { name: '費用' });
    const fee = await api(t, 'POST', '/admin/products', staff, { name: '入會費', price: 1000, categoryId: cat.body.id });
    expect(fee.status).toBe(201);
    const tp = await prisma.ticketPlan.create({ data: { tenantId: w.tenantId, ticketTypeId: w.ticketTypeId, name: '團課 10 堂', credits: 10, price: 3000, validDays: 90 } });
    const pp = await prisma.passPlan.create({ data: { tenantId: w.tenantId, code: `P-${randomUUID()}`, name: '888 一年約', monthlyPrice: 888, contractMonths: 12 } });
    const [m] = await createMembers(w, 1, 0);

    const cata = await api(t, 'GET', '/admin/pos/catalog', staff);
    expect(cata.body.ticketPlans.map((x: any) => x.id)).toContain(tp.id);

    // credits need a member
    expect((await sell({ items: [{ kind: 'TICKET_PLAN', refId: tp.id, qty: 1 }] })).body.code).toBe('MEMBER_REQUIRED');

    const key = randomUUID();
    const body = {
      memberId: m.memberId, discount: 100, paymentMethod: 'CARD',
      items: [{ kind: 'PRODUCT', refId: fee.body.id, qty: 1 }, { kind: 'TICKET_PLAN', refId: tp.id, qty: 2 }, { kind: 'PASS_PLAN', refId: pp.id, qty: 1 }],
    };
    const r = await sell(body, key);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ subtotal: '7888', discount: '100', total: '7788', paymentMethod: 'CARD' });
    const wallet = await prisma.memberWallet.findFirstOrThrow({ where: { tenantId: w.tenantId, memberId: m.memberId, ticketPlanId: tp.id } });
    expect(wallet.balance).toBe(20);
    expect(Number(wallet.unitValue)).toBe(300);
    const ms = await prisma.membership.findFirstOrThrow({ where: { tenantId: w.tenantId, memberId: m.memberId, passPlanId: pp.id } });
    expect(ms.status).toBe('ACTIVE');
    expect(ms.contractEnd).not.toBeNull();

    // replay: same sale, nothing created twice
    const again = await sell(body, key);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(r.body.id);
    expect(await prisma.memberWallet.count({ where: { tenantId: w.tenantId, memberId: m.memberId } })).toBe(2);
    // a second active membership of the same plan is refused
    expect((await sell({ memberId: m.memberId, items: [{ kind: 'PASS_PLAN', refId: pp.id, qty: 1 }] })).body.code).toBe('ALREADY_HAS_PLAN');
    expect((await sell({ items: [{ kind: 'PRODUCT', refId: fee.body.id, qty: 1 }], discount: 5000 })).body.code).toBe('DISCOUNT_TOO_LARGE');

    const day = await api(t, 'GET', `/admin/branches/${w.branchId}/sales`, staff);
    expect(day.body).toMatchObject({ count: 1, total: 7788, byMethod: { CARD: 7788, CASH: 0 } });
  });

  it('creates and edits members; phone unique per brand', async () => {
    const c = await api(t, 'POST', '/admin/members', staff, { name: '新會員', phone: '0911-222-333', email: 'a@b.co' });
    expect(c.status).toBe(201);
    expect(c.body.phone).toBe('0911222333');
    expect((await api(t, 'POST', '/admin/members', staff, { name: 'dup', phone: '0911222333' })).body.code).toBe('MEMBER_PHONE_TAKEN');
    expect((await api(t, 'POST', '/admin/members', staff, { name: 'bad', phone: '12345' })).body.code).toBe('INVALID_PHONE');
    // another brand may use the same phone
    expect((await api(t, 'POST', '/admin/members', { tenantId: other.tenantId, staffId: other.staffId }, { name: 'x', phone: '0911222333' })).status).toBe(201);
    const u = await api(t, 'PATCH', `/admin/members/${c.body.id}`, staff, { status: 'SUSPENDED', note: '欠費' });
    expect(u.body).toMatchObject({ status: 'SUSPENDED', note: '欠費' });
    const d = await api(t, 'GET', `/admin/members/${c.body.id}`, staff);
    expect(d.body).toMatchObject({ name: '新會員', memberships: [], wallets: [], visitCount: 0 });
  });

  it('puts a membership on leave and pushes the contract end out on 銷假', async () => {
    const [m] = await createMembers(w, 1, 0);
    const pp = await prisma.passPlan.create({ data: { tenantId: w.tenantId, code: `L-${randomUUID()}`, name: 'plan', monthlyPrice: 888, contractMonths: 12 } });
    const ms = await prisma.membership.create({
      data: { tenantId: w.tenantId, memberId: m.memberId, passPlanId: pp.id, billingMode: 'MANUAL', contractStart: new Date(`${dayFromNow(-40)}T00:00:00Z`), contractEnd: new Date(`${dayFromNow(300)}T00:00:00Z`), paidThrough: new Date(`${dayFromNow(30)}T00:00:00Z`) },
    });
    const l = await api(t, 'POST', `/admin/memberships/${ms.id}/leave`, staff, { endDate: dayFromNow(14), reason: '出國' });
    expect(l.status).toBe(201);
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: ms.id } })).status).toBe('PAUSED');
    expect((await api(t, 'POST', `/admin/memberships/${ms.id}/leave`, staff, { endDate: dayFromNow(14) })).body.code).toBe('ALREADY_ON_LEAVE');
    // pretend the leave started 10 days ago
    await prisma.membershipLeave.updateMany({ where: { membershipId: ms.id }, data: { startDate: new Date(`${dayFromNow(-10)}T00:00:00Z`) } });
    const r = await api(t, 'POST', `/admin/memberships/${ms.id}/resume`, staff);
    expect(r.status).toBe(200);
    expect(r.body.days).toBe(10);
    const after = await prisma.membership.findUniqueOrThrow({ where: { id: ms.id } });
    expect(after.status).toBe('ACTIVE');
    expect(after.contractEnd!.toISOString().slice(0, 10)).toBe(dayFromNow(310));
    expect((await api(t, 'POST', `/admin/memberships/${ms.id}/resume`, staff)).body.code).toBe('NOT_ON_LEAVE');
  });

  it('books a group class for a member (代約) and opens + books a private class (約私課)', async () => {
    const s = await createSession(w, { startInHours: 30 });
    const [m] = await createMembers(w, 1, 3);
    const opts = await api(t, 'GET', `/admin/members/${m.memberId}/payment-options?sessionId=${s.id}`, staff);
    expect(opts.body.options).toEqual([expect.objectContaining({ paymentSource: 'WALLET', id: m.walletId, ok: true })]);
    const b = await api(t, 'POST', '/admin/bookings', staff, { memberId: m.memberId, sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId }, { 'idempotency-key': randomUUID() });
    expect(b.status).toBe(201);
    expect(b.body).toMatchObject({ memberId: m.memberId, sessionId: s.id, status: 'BOOKED' });

    const priv = await prisma.course.create({ data: { tenantId: w.tenantId, categoryId: w.categoryId, name: '1對1', type: 'PRIVATE', defaultMinutes: 60, defaultCapacity: 1 } });
    const body = { branchId: w.branchId, memberId: m.memberId, courseId: priv.id, coachId: w.coachId, roomId: w.roomId, date: dayFromNow(20), time: '15:00', paymentSource: 'WALLET', walletId: m.walletId };
    const p = await api(t, 'POST', '/admin/private-bookings', staff, body);
    expect(p.status).toBe(201);
    const ps = await prisma.session.findUniqueOrThrow({ where: { id: p.body.sessionId } });
    expect(ps).toMatchObject({ capacity: 1, bookedCount: 1 });

    // no credits left for this one → the opened slot is removed again
    const [broke] = await createMembers(w, 1, 0);
    const before = await prisma.session.count({ where: { tenantId: w.tenantId, courseId: priv.id } });
    const f = await api(t, 'POST', '/admin/private-bookings', staff, { ...body, memberId: broke.memberId, walletId: broke.walletId, time: '17:00' });
    expect(f.body.code).toBe('INSUFFICIENT_CREDIT');
    expect(await prisma.session.count({ where: { tenantId: w.tenantId, courseId: priv.id } })).toBe(before);
    // a group course can't go through 約私課
    expect((await api(t, 'POST', '/admin/private-bookings', staff, { ...body, courseId: w.courseId, time: '18:00' })).body.code).toBe('NOT_PRIVATE_COURSE');
  });
});
