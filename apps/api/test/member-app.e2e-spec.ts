import { randomUUID } from 'node:crypto';
import { api, book, createMembers, createMembership, createSession, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { quotaPeriod } from '../src/common/time';

/** Read endpoints used by the member web app. */
describe('member app read endpoints', () => {
  let t: TestApp;
  let w: World;
  let other: World;
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('APP');
    other = await createWorld('APP-OTHER');
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('GET /course-categories lists only the tenant\'s categories', async () => {
    const r = await api(t, 'GET', '/course-categories', { tenantId: w.tenantId });
    expect(r.status).toBe(200);
    expect(r.body.map((c: any) => c.id).sort()).toEqual([w.categoryId, w.otherCategoryId].sort());
    expect(r.body[0]).toEqual({ id: expect.any(String), code: expect.any(String), name: expect.any(String) });
    const o = await api(t, 'GET', '/course-categories', { tenantId: other.tenantId });
    expect(o.body.map((c: any) => c.id)).not.toContain(w.categoryId);
  });

  it('GET /branches/:id returns the branch with effective settings (branch override wins), 404 across tenants', async () => {
    const r = await api(t, 'GET', `/branches/${w.branchId}`, { tenantId: w.tenantId });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: w.branchId, timezone: 'Asia/Taipei', bookingOpenDays: 7, cancelDeadlineHours: 12 });
    expect(r.body.tenantName).toMatch(/^APP-/);

    const w2 = await createWorld('APP-OVR');
    await prisma.branchSettings.create({ data: { tenantId: w2.tenantId, branchId: w2.branchId, bookingOpenDays: 3 } });
    const o = await api(t, 'GET', `/branches/${w2.branchId}`, { tenantId: w2.tenantId });
    expect(o.body.bookingOpenDays).toBe(3);
    expect(o.body.cancelDeadlineHours).toBe(12);

    const x = await api(t, 'GET', `/branches/${w.branchId}`, { tenantId: other.tenantId });
    expect(x.status).toBe(404);
    expect(x.body.code).toBe('BRANCH_NOT_FOUND');
  });

  it('GET /branches/:id/coaches lists branch coaches with categories, filterable by category', async () => {
    await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: w.coachId, categoryId: w.categoryId } });
    const hy = await prisma.coach.create({ data: { tenantId: w.tenantId, name: 'Hyrox coach', type: 'FREELANCE' } });
    await prisma.coachBranch.create({ data: { tenantId: w.tenantId, coachId: hy.id, branchId: w.branchId } });
    await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: hy.id, categoryId: w.otherCategoryId } });
    // inactive and not-at-branch coaches are not listed
    const gone = await prisma.coach.create({ data: { tenantId: w.tenantId, name: 'Inactive', type: 'STAFF', active: false } });
    await prisma.coachBranch.create({ data: { tenantId: w.tenantId, coachId: gone.id, branchId: w.branchId } });
    await prisma.coach.create({ data: { tenantId: w.tenantId, name: 'Elsewhere', type: 'STAFF' } });

    const all = await api(t, 'GET', `/branches/${w.branchId}/coaches`, { tenantId: w.tenantId });
    expect(all.status).toBe(200);
    const byId = Object.fromEntries(all.body.map((c: any) => [c.id, c]));
    expect(Object.keys(byId).sort()).toEqual([w.coachId, hy.id].sort());
    expect(byId[hy.id]).toEqual({ id: hy.id, name: 'Hyrox coach', type: 'FREELANCE', avatarUrl: null, photoUrl: null, categoryIds: [w.otherCategoryId] });

    const f = await api(t, 'GET', `/branches/${w.branchId}/coaches?categoryId=${w.otherCategoryId}`, { tenantId: w.tenantId });
    expect(f.body.map((c: any) => c.id)).toEqual([hy.id]);

    const x = await api(t, 'GET', `/branches/${w.branchId}/coaches`, { tenantId: other.tenantId });
    expect(x.status).toBe(404);
  });

  it('GET /branches/:id/sessions?date= returns only that calendar day in the branch timezone', async () => {
    const tpeToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
    const midnightTpe = Date.parse(`${tpeToday}T00:00:00Z`) - 8 * HOUR; // today 00:00 Taipei
    const day = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date(midnightTpe + n * DAY + HOUR));
    const at = (n: number, hh: number, mm = 0) => new Date(midnightTpe + n * DAY + hh * HOUR + mm * 60_000);
    const mk = (startAt: Date) =>
      prisma.session.create({
        data: {
          tenantId: w.tenantId, branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId,
          startAt, minutes: 50, capacity: 10, publishAt: new Date(Date.now() - DAY), bookingOpenAt: new Date(Date.now() - HOUR),
        },
      });
    const early = await mk(at(3, 7, 30)); // 07:30 Taipei = previous day 23:30 UTC
    const late = await mk(at(3, 23, 30));
    const nextDay = await mk(at(4, 0, 30));
    const prevDay = await mk(at(2, 23, 59));

    const r = await api(t, 'GET', `/branches/${w.branchId}/sessions?date=${day(3)}`, { tenantId: w.tenantId });
    expect(r.status).toBe(200);
    expect(r.body.map((s: any) => s.id)).toEqual([early.id, late.id]);
    expect(r.body[0]).toMatchObject({ categoryId: w.categoryId, courseId: w.courseId, seatsLeft: 10 });
    const ids4 = (await api(t, 'GET', `/branches/${w.branchId}/sessions?date=${day(4)}`, { tenantId: w.tenantId })).body.map((s: any) => s.id);
    expect(ids4).toContain(nextDay.id);
    expect(ids4).not.toContain(prevDay.id);

    for (const bad of ['2026-1-01', 'tomorrow', '2026-13-45']) {
      const b = await api(t, 'GET', `/branches/${w.branchId}/sessions?date=${bad}`, { tenantId: w.tenantId });
      expect(b.status).toBe(400);
      expect(b.body.code).toBe('INVALID_INPUT');
    }
    // without ?date the full list still works
    const full = await api(t, 'GET', `/branches/${w.branchId}/sessions`, { tenantId: w.tenantId });
    expect(full.body.map((s: any) => s.id)).toEqual(expect.arrayContaining([early.id, late.id, nextDay.id, prevDay.id]));
  });

  it('GET /me/summary reports this month\'s quota usage, add-ons, wallets and upcoming count', async () => {
    const [m] = await createMembers(w, 1, 4);
    const ms = await createMembership(w, m.memberId, { perMonth: 6, addon: { perMonth: 2 } });
    const s = await createSession(w, { startInHours: 1 });
    const b = await book(t, { tenantId: w.tenantId, memberId: m.memberId }, { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
    expect(b.status).toBe(201);
    const samePeriod = quotaPeriod(s.startAt, 'Asia/Taipei') === quotaPeriod(new Date(), 'Asia/Taipei');

    const r = await api(t, 'GET', `/me/summary?branchId=${w.branchId}`, { tenantId: w.tenantId, memberId: m.memberId });
    expect(r.status).toBe(200);
    expect(r.body.member.id).toBe(m.memberId);
    expect(r.body.period).toBe(quotaPeriod(new Date(), 'Asia/Taipei'));
    expect(r.body.upcomingBookings).toBe(1);
    expect(r.body.memberships).toHaveLength(1);
    const q = r.body.memberships[0].quotas;
    expect(q[0]).toMatchObject({ source: 'base', categoryId: w.categoryId, perMonth: 6, used: samePeriod ? 1 : 0, remaining: samePeriod ? 5 : 6 });
    expect(q[1]).toMatchObject({ categoryId: w.categoryId, perMonth: 2, used: 0, remaining: 2, label: 'addon' });
    expect(r.body.wallets).toEqual([expect.objectContaining({ id: m.walletId, balance: 4, categoryId: null })]);

    const unlimited = await createMembers(w, 1, 0);
    await createMembership(w, unlimited[0].memberId, { perMonth: null });
    const u = await api(t, 'GET', '/me/summary', { tenantId: w.tenantId, memberId: unlimited[0].memberId });
    expect(u.body.memberships[0].quotas[0]).toMatchObject({ perMonth: null, remaining: null });
    expect(u.body.wallets).toEqual([]); // empty wallet hidden

    expect((await api(t, 'GET', '/me/summary', { tenantId: w.tenantId })).status).toBe(401);
    // a member of another tenant cannot read it with this tenant's header
    const [om] = await createMembers(other, 1);
    expect((await api(t, 'GET', '/me/summary', { tenantId: w.tenantId, memberId: om.memberId })).status).toBe(401);
  });

  it('GET /me/bookings splits upcoming/history and reports the cancel deadline', async () => {
    const [m] = await createMembers(w, 1, 5);
    const as = { tenantId: w.tenantId, memberId: m.memberId };
    const soon = await createSession(w, { startInHours: 2 }); // inside the 12h cancel window
    const later = await createSession(w, { startInHours: 72 });
    const dropped = await createSession(w, { startInHours: 96 });
    for (const s of [soon, later, dropped]) {
      expect((await book(t, as, { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId })).status).toBe(201);
    }
    const toCancel = (await prisma.booking.findFirstOrThrow({ where: { tenantId: w.tenantId, sessionId: dropped.id } })).id;
    expect((await api(t, 'POST', `/bookings/${toCancel}/cancel`, as)).status).toBe(200);

    const r = await api(t, 'GET', '/me/bookings', as);
    expect(r.status).toBe(200);
    expect(r.body.upcoming.map((b: any) => b.session.id)).toEqual([soon.id, later.id]);
    const [a, b] = r.body.upcoming;
    expect(a.cancellable).toBe(false);
    expect(b.cancellable).toBe(true);
    expect(new Date(b.cancelDeadline).getTime()).toBe(later.startAt.getTime() - 12 * HOUR);
    expect(b.session).toMatchObject({ course: 'Burn', categoryId: w.categoryId, coach: { id: w.coachId }, branch: { id: w.branchId } });
    expect(r.body.history.map((x: any) => [x.id, x.status, x.cancellable])).toEqual([[toCancel, 'CANCELLED', false]]);

    // another member of the same tenant sees none of these
    const [m2] = await createMembers(w, 1);
    const r2 = await api(t, 'GET', '/me/bookings', { tenantId: w.tenantId, memberId: m2.memberId });
    expect(r2.body).toEqual({ upcoming: [], history: [] });
    expect((await api(t, 'GET', '/me/bookings', { tenantId: other.tenantId, memberId: m.memberId })).status).toBe(401);
    expect((await api(t, 'GET', '/me/bookings', { tenantId: w.tenantId, memberId: randomUUID() })).status).toBe(401);
  });
});
