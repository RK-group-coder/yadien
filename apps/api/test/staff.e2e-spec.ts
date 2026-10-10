import { api, book, createMembers, createSession, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { localDate } from '../src/common/time';

/** In-store staff page read endpoints. */
describe('staff page endpoints', () => {
  let t: TestApp;
  let w: World;
  let other: World;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('STAFF');
    other = await createWorld('STAFF-OTHER');
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('GET /admin/me returns the staff member, role and branches', async () => {
    const r = await api(t, 'GET', '/admin/me', { tenantId: w.tenantId, staffId: w.staffId });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: w.staffId, name: 'boss', role: { name: 'manager', permissions: ['*'] }, branches: [{ id: w.branchId }] });
    expect(r.body.tenantName).toMatch(/^STAFF-/);
    expect((await api(t, 'GET', '/admin/me', { tenantId: w.tenantId })).status).toBe(401);
    expect((await api(t, 'GET', '/admin/me', { tenantId: other.tenantId, staffId: w.staffId })).status).toBe(401);
  });

  it('GET /admin/branches/:id/sessions lists the day (cancelled included) with rosters', async () => {
    // starts in 20h so the member cancel below is still before the 12h deadline; query its own local date
    const live = await createSession(w, { startInHours: 20 });
    const day = localDate(live.startAt, 'Asia/Taipei');
    const off = await createSession(w, { startInHours: 20, status: 'CANCELLED' });
    const [a, b] = await createMembers(w, 2);
    expect((await book(t, { tenantId: w.tenantId, memberId: a.memberId }, { sessionId: live.id, paymentSource: 'WALLET', walletId: a.walletId })).status).toBe(201);
    const bb = await book(t, { tenantId: w.tenantId, memberId: b.memberId }, { sessionId: live.id, paymentSource: 'WALLET', walletId: b.walletId });
    await api(t, 'POST', `/bookings/${bb.body.id}/cancel`, { tenantId: w.tenantId, memberId: b.memberId });

    const staff = { tenantId: w.tenantId, staffId: w.staffId };
    const r = await api(t, 'GET', `/admin/branches/${w.branchId}/sessions?date=${day}`, staff);
    expect(r.status).toBe(200);
    expect(r.body.date).toBe(day);
    const ids = r.body.sessions.map((s: any) => s.id);
    expect(ids).toEqual(expect.arrayContaining([live.id, off.id]));
    const s = r.body.sessions.find((x: any) => x.id === live.id);
    expect(s).toMatchObject({ status: 'NORMAL', bookedCount: 1, coach: { id: w.coachId }, course: 'Burn' });
    expect(s.bookings.map((x: any) => [x.member.id, x.status])).toEqual([[a.memberId, 'BOOKED'], [b.memberId, 'CANCELLED']]);
    expect(r.body.sessions.find((x: any) => x.id === off.id).status).toBe('CANCELLED');

    // redeem from the roster, then it shows as REDEEMED
    const booked = s.bookings[0].id;
    expect((await api(t, 'POST', `/admin/bookings/${booked}/redeem`, staff)).status).toBe(200);
    const again = await api(t, 'GET', `/admin/branches/${w.branchId}/sessions?date=${day}`, staff);
    expect(again.body.sessions.find((x: any) => x.id === live.id).bookings[0].status).toBe('REDEEMED');

    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/sessions?date=2026-13-40`, staff)).status).toBe(400);
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/sessions`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(404);
  });
});
