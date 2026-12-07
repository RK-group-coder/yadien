import { randomUUID } from 'node:crypto';
import { api, book, bookedCount, createMembers, createSession, createWorld, prisma, startApp, TestApp, walletBalance, World } from './helpers';
import { AutomationService } from '../src/automation/automation.service';
import { addDays, localDate } from '../src/common/time';

const TZ = 'Asia/Taipei';
const HOUR = 3_600_000;
const dayFromNow = (n: number) => localDate(addDays(new Date(), n), TZ);

/** 系統設定、預約管理、場租、自動化、行銷與通知、折扣碼、會員欄位與轉讓. */
describe('settings, rentals, automation, marketing and member transfers', () => {
  let t: TestApp;
  let w: World;
  let staff: { tenantId: string; staffId: string };

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('MKT');
    staff = { tenantId: w.tenantId, staffId: w.staffId };
    await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: w.coachId, categoryId: w.categoryId } });
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  const as = (m: { memberId: string }) => ({ tenantId: w.tenantId, memberId: m.memberId });
  const setPrefs = (body: object) => api(t, 'PATCH', '/admin/settings/prefs', staff, body);

  it('reads and validates prefs; branch info is editable', async () => {
    const p = await api(t, 'GET', '/admin/settings/prefs', staff);
    expect(p.body).toMatchObject({ bookingCutoff: { mode: 'START' }, repeatRule: 'FOLLOW', autoCancel: { enabled: false } });
    const r = await setPrefs({ receipts: { sale: 'RECEIPT_ONLY' }, courseImage: 'COACH' });
    expect(r.status).toBe(200);
    expect(r.body.receipts).toMatchObject({ sale: 'RECEIPT_ONLY', topup: 'RECEIPT_INVOICE' });
    expect(r.body.courseImage).toBe('COACH');
    expect((await setPrefs({ autoCancel: { hoursBefore: 999 } })).status).toBe(400);

    const info = await api(t, 'PATCH', `/admin/branches/${w.branchId}/info`, staff, { address: '台北市信義區松仁路 100 號', phone: '02-2345-6789', openHours: '06:00–23:00' });
    expect(info.status).toBe(200);
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/info`, staff)).body).toMatchObject({ address: '台北市信義區松仁路 100 號', openHours: '06:00–23:00' });
  });

  it('closes self-booking per 最晚自行預約時間; staff can cancel past the deadline with a refund', async () => {
    const [m] = await createMembers(w, 1, 5);
    const soon = await createSession(w, { startInHours: 1 });
    await setPrefs({ bookingCutoff: { mode: 'BEFORE', minutes: 120 } });
    const closed = await book(t, as(m), { sessionId: soon.id, paymentSource: 'WALLET', walletId: m.walletId });
    expect(closed.body.code).toBe('BOOKING_CLOSED');
    await setPrefs({ bookingCutoff: { mode: 'START', minutes: 0 } });
    const ok = await book(t, as(m), { sessionId: soon.id, paymentSource: 'WALLET', walletId: m.walletId });
    expect(ok.status).toBe(201);
    expect(await walletBalance(m.walletId)).toBe(4);
    // the member is past the 12h cancel deadline
    expect((await api(t, 'POST', `/bookings/${ok.body.id}/cancel`, as(m))).body.code).toBe('CANCEL_DEADLINE_PASSED');
    const c = await api(t, 'POST', `/admin/bookings/${ok.body.id}/cancel`, staff);
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'STAFF_CANCELLED' });
    expect(await walletBalance(m.walletId)).toBe(5);
    expect(await bookedCount(soon.id)).toBe(0);
    const other = await createWorld('MKT-OTHER');
    expect((await api(t, 'POST', `/admin/bookings/${ok.body.id}/cancel`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(404);
  });

  it('SAME_AS_FIRST opens every class of a series together with the first', async () => {
    const base = { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId, date: dayFromNow(20), time: '07:10', repeatWeeks: 3 };
    const r = await api(t, 'POST', '/admin/schedule', staff, { ...base, repeatRule: 'SAME_AS_FIRST' });
    expect(r.status).toBe(201);
    const rows = await prisma.session.findMany({ where: { tenantId: w.tenantId, seriesId: r.body.seriesId }, orderBy: { startAt: 'asc' } });
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((s) => s.bookingOpenAt.toISOString())).size).toBe(1);
    const f = await api(t, 'POST', '/admin/schedule', staff, { ...base, time: '09:10', repeatRule: 'FOLLOW' });
    const rows2 = await prisma.session.findMany({ where: { tenantId: w.tenantId, seriesId: f.body.seriesId } });
    expect(new Set(rows2.map((s) => s.bookingOpenAt.toISOString())).size).toBe(3);
  });

  it('room rentals block classes in that room and vice versa', async () => {
    const date = dayFromNow(25);
    const rent = (body: object) => api(t, 'POST', '/admin/rentals', staff, { branchId: w.branchId, roomId: w.roomId, date, renterName: '外部瑜珈工作室', fee: 1500, ...body });
    const r = await rent({ start: '14:00', end: '16:00' });
    expect(r.status).toBe(201);
    expect((await rent({ start: '15:00', end: '17:00' })).body.code).toBe('ROOM_RENTED');
    const cls = { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId, date, repeatWeeks: 1 };
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...cls, time: '15:30' })).body.code).toBe('ROOM_RENTED');
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...cls, time: '18:00' })).status).toBe(201);
    expect((await rent({ start: '17:30', end: '18:30' })).body.code).toBe('ROOM_BUSY');
    expect((await rent({ start: '16:00', end: '15:00' })).status).toBe(400);

    const sched = await api(t, 'GET', `/admin/branches/${w.branchId}/schedule?from=${date}&days=1`, staff);
    expect(sched.body.rentals).toEqual([expect.objectContaining({ id: r.body.id, renterName: '外部瑜珈工作室', room: expect.objectContaining({ id: w.roomId }) })]);
    expect((await api(t, 'POST', `/admin/rentals/${r.body.id}/cancel`, staff)).status).toBe(200);
    expect((await api(t, 'POST', `/admin/rentals/${r.body.id}/cancel`, staff)).body.code).toBe('RENTAL_ALREADY_CANCELLED');
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...cls, time: '15:30' })).status).toBe(201);
  });

  it('automation auto-cancels classes under the minimum, notifies, reminds once and delivers scheduled notifications', async () => {
    const auto = t.app.get(AutomationService);
    const [a, b] = await createMembers(w, 2, 5);
    const thin = await createSession(w, { startInHours: 2 });
    await prisma.session.update({ where: { id: thin.id }, data: { minSize: 3 } });
    const full = await createSession(w, { startInHours: 1.5 });
    expect((await book(t, as(a), { sessionId: thin.id, paymentSource: 'WALLET', walletId: a.walletId })).status).toBe(201);
    expect((await book(t, as(b), { sessionId: full.id, paymentSource: 'WALLET', walletId: b.walletId })).status).toBe(201);

    // off by default: nothing is cancelled
    expect((await auto.runTenant(w.tenantId)).autoCancelled).toBe(0);
    await setPrefs({ autoCancel: { enabled: true, hoursBefore: 3 }, reminder: { enabled: true, hoursBefore: 3 } });
    const later = await api(t, 'POST', '/admin/notifications', staff, { title: '週年慶', body: '全館 9 折', audience: { type: 'MEMBERS', ids: [a.memberId] }, sendAt: new Date(Date.now() + HOUR).toISOString() });
    expect(later.body.status).toBe('SCHEDULED');
    await prisma.notification.update({ where: { id: later.body.id }, data: { sendAt: new Date(Date.now() - 1000) } });

    const r = await api(t, 'POST', '/admin/automation/run', staff);
    expect(r.status).toBe(200);
    expect(r.body.autoCancelled).toBeGreaterThanOrEqual(1);
    expect(r.body.delivered).toBe(1);
    expect(await prisma.session.findUniqueOrThrow({ where: { id: thin.id } })).toMatchObject({ status: 'CANCELLED', cancelReason: 'AUTO_MIN_SIZE' });
    expect(await walletBalance(a.walletId)).toBe(5);

    const inboxA = await api(t, 'GET', '/me/notifications', as(a));
    expect(inboxA.body.items.map((i: any) => i.title)).toEqual(expect.arrayContaining([expect.stringContaining('停課通知'), '週年慶']));
    const inboxB = await api(t, 'GET', '/me/notifications', as(b));
    const reminder = inboxB.body.items.find((i: any) => i.title.startsWith('課前提醒'));
    expect(reminder).toBeTruthy();
    // the reminder goes out once
    await auto.runTenant(w.tenantId);
    expect((await api(t, 'GET', '/me/notifications', as(b))).body.items.filter((i: any) => i.title.startsWith('課前提醒'))).toHaveLength(1);
    expect((await api(t, 'POST', `/me/notifications/${reminder.id}/read`, as(b))).status).toBe(200);
    expect((await api(t, 'GET', '/me/notifications', as(b))).body.unread).toBe(0);
    await setPrefs({ autoCancel: { enabled: false }, reminder: { enabled: false } });
  });

  it('targets notification audiences and can cancel a scheduled one', async () => {
    const pv = await api(t, 'POST', '/admin/notifications/preview', staff, { audience: { type: 'ALL' } });
    expect(pv.status).toBe(200);
    expect(pv.body.count).toBeGreaterThan(0);
    const n = await api(t, 'POST', '/admin/notifications', staff, { title: '颱風停課', body: '明日全館休館', audience: { type: 'ALL' }, channels: ['APP', 'EMAIL'] });
    expect(n.status).toBe(201);
    expect(n.body).toMatchObject({ status: 'SENT', recipientCount: pv.body.count });
    const s = await api(t, 'POST', '/admin/notifications', staff, { title: '預告', body: 'x', audience: { type: 'ALL' }, sendAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await api(t, 'POST', `/admin/notifications/${s.body.id}/cancel`, staff)).status).toBe(200);
    expect((await api(t, 'POST', `/admin/notifications/${n.body.id}/cancel`, staff)).body.code).toBe('NOTIFICATION_NOT_SCHEDULED');
    expect((await api(t, 'POST', '/admin/notifications', staff, { title: 'x', body: 'y', audience: { type: 'PLAN' } })).status).toBe(400);
    const list = await api(t, 'GET', '/admin/notifications', staff);
    expect(list.body.counts.CANCELLED).toBe(1);
  });

  it('shows live banners to members only within their dates', async () => {
    const live = await api(t, 'POST', '/admin/banners', staff, { title: '新課上線', imageUrl: 'https://example.com/a.jpg' });
    expect(live.status).toBe(201);
    await api(t, 'POST', '/admin/banners', staff, { title: '未來活動', imageUrl: 'https://example.com/b.jpg', startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    const shown = await api(t, 'GET', '/banners', { tenantId: w.tenantId });
    expect(shown.body.map((b: any) => b.title)).toEqual(['新課上線']);
    await api(t, 'PATCH', `/admin/banners/${live.body.id}`, staff, { active: false });
    expect((await api(t, 'GET', '/banners', { tenantId: w.tenantId })).body).toEqual([]);
  });

  it('applies discount codes at POS with min spend, usage limit and stats', async () => {
    const cat = await api(t, 'POST', '/admin/product-categories', staff, { name: '用品' });
    const towel = await api(t, 'POST', '/admin/products', staff, { name: '毛巾', price: 500, categoryId: cat.body.id });
    const c = await api(t, 'POST', '/admin/coupons', staff, { code: 'vip100', name: '會員折百', kind: 'AMOUNT', value: 100, minSpend: 800, usageLimit: 1 });
    expect(c.status).toBe(201);
    expect(c.body.code).toBe('VIP100');
    expect((await api(t, 'POST', '/admin/coupons', staff, { code: 'VIP100', name: 'x', kind: 'AMOUNT', value: 1 })).body.code).toBe('COUPON_CODE_TAKEN');
    expect((await api(t, 'GET', '/admin/coupons/check?code=vip100&subtotal=500', staff)).body.code).toBe('COUPON_MIN_SPEND');
    expect((await api(t, 'GET', '/admin/coupons/check?code=vip100&subtotal=1000', staff)).body.discount).toBe(100);

    const sell = (qty: number) => api(t, 'POST', '/admin/sales', staff, { branchId: w.branchId, paymentMethod: 'CASH', couponCode: 'vip100', items: [{ kind: 'PRODUCT', refId: towel.body.id, qty }] }, { 'idempotency-key': randomUUID() });
    expect((await sell(1)).body.code).toBe('COUPON_MIN_SPEND');
    const s = await sell(2);
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({ subtotal: '1000', total: '900' });
    expect((await sell(2)).body.code).toBe('COUPON_USED_UP');

    const pct = await api(t, 'POST', '/admin/coupons', staff, { code: 'OFF20', name: '八折', kind: 'PERCENT', value: 20 });
    expect((await api(t, 'GET', '/admin/coupons/check?code=off20&subtotal=1000', staff)).body.discount).toBe(200);
    expect(pct.status).toBe(201);
    const list = await api(t, 'GET', '/admin/coupons', staff);
    expect(list.body.coupons.find((x: any) => x.code === 'VIP100')).toMatchObject({ usedCount: 1, stats: { orders: 1, discount: 100, revenue: 900 } });
  });

  it('validates custom member fields and exports them in the CSV', async () => {
    const f = await api(t, 'POST', '/admin/member-fields', staff, { label: '緊急聯絡人', type: 'TEXT', required: true });
    expect(f.status).toBe(201);
    const g = await api(t, 'POST', '/admin/member-fields', staff, { label: '運動目標', type: 'SELECT', options: ['減脂', '增肌'] });
    expect((await api(t, 'POST', '/admin/member-fields', staff, { label: 'x', type: 'SELECT' })).status).toBe(400);

    const phone = `09${String(Date.now()).slice(-8)}`;
    expect((await api(t, 'POST', '/admin/members', staff, { name: '林小安', phone })).body.code).toBe('CUSTOM_FIELD_REQUIRED');
    expect((await api(t, 'POST', '/admin/members', staff, { name: '林小安', phone, customFields: { [f.body.key]: '媽媽', [g.body.key]: '跑步' } })).body.code).toBe('INVALID_CUSTOM_FIELD');
    const m = await api(t, 'POST', '/admin/members', staff, { name: '林小安', phone, customFields: { [f.body.key]: '媽媽 0911', [g.body.key]: '增肌', junk: 'x' } });
    expect(m.status).toBe(201);
    expect(m.body.customFields).toEqual({ [f.body.key]: '媽媽 0911', [g.body.key]: '增肌' });
    const d = await api(t, 'GET', `/admin/members/${m.body.id}`, staff);
    expect(d.body.fields.map((x: any) => x.label)).toEqual(['緊急聯絡人', '運動目標']);
    expect((await api(t, 'PATCH', `/admin/members/${m.body.id}`, staff, { customFields: { [g.body.key]: null } })).body.customFields).toEqual({ [f.body.key]: '媽媽 0911' });

    const res = await fetch(`${t.baseUrl}/admin/member-list.csv?q=${phone}`, { headers: { 'x-tenant-id': w.tenantId, 'x-staff-id': w.staffId } });
    expect(res.headers.get('content-type')).toContain('text/csv');
    const csv = await res.text();
    const [head, row] = csv.replace(/^﻿/, '').trim().split('\r\n');
    expect(head).toContain('緊急聯絡人');
    expect(row).toContain('林小安');
    expect(row).toContain('媽媽 0911');
  });

  it('transfers part of a wallet and a whole membership, with history on both members', async () => {
    const [from, to] = await createMembers(w, 2, 10);
    const r = await api(t, 'POST', `/admin/wallets/${from.walletId}/transfer`, staff, { toMemberId: to.memberId, credits: 4, note: '轉給家人' });
    expect(r.status).toBe(201);
    expect(await walletBalance(from.walletId)).toBe(6);
    expect(await walletBalance(r.body.newWalletId)).toBe(4);
    expect((await api(t, 'POST', `/admin/wallets/${from.walletId}/transfer`, staff, { toMemberId: to.memberId, credits: 7 })).body.code).toBe('INSUFFICIENT_CREDITS');
    expect((await api(t, 'POST', `/admin/wallets/${from.walletId}/transfer`, staff, { toMemberId: from.memberId, credits: 1 })).body.code).toBe('SAME_MEMBER');
    const txns = await prisma.walletTransaction.findMany({ where: { tenantId: w.tenantId, reason: 'TRANSFER' } });
    expect(txns.map((x) => x.delta).sort((a, b) => a - b)).toEqual([-4, 4]);

    const pp = await prisma.passPlan.create({ data: { tenantId: w.tenantId, code: `P-${randomUUID()}`, name: '月卡', monthlyPrice: 1500 } });
    const ms = await prisma.membership.create({ data: { tenantId: w.tenantId, memberId: from.memberId, passPlanId: pp.id, contractStart: new Date(`${dayFromNow(-10)}T00:00:00Z`), billingMode: 'MANUAL' } });
    const mt = await api(t, 'POST', `/admin/memberships/${ms.id}/transfer`, staff, { toMemberId: to.memberId });
    expect(mt.status).toBe(201);
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: ms.id } })).memberId).toBe(to.memberId);

    const hist = (await api(t, 'GET', `/admin/members/${to.memberId}`, staff)).body.transfers;
    expect(hist.map((h: any) => [h.kind, h.direction])).toEqual(expect.arrayContaining([['WALLET', 'IN'], ['MEMBERSHIP', 'IN']]));
    expect((await api(t, 'GET', `/admin/members/${from.memberId}`, staff)).body.transfers.every((h: any) => h.direction === 'OUT')).toBe(true);
  });
});
