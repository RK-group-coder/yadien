import { api, book, createMembers, createSession, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { addDays, addHours, localDate, zonedInstant } from '../src/common/time';

const TZ = 'Asia/Taipei';

/** 入館紀錄 & 流量統計. */
describe('visits and traffic insights', () => {
  let t: TestApp;
  let w: World;
  let other: World;
  let staff: { tenantId: string; staffId: string };

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('TRAFFIC');
    other = await createWorld('TRAFFIC-OTHER');
    staff = { tenantId: w.tenantId, staffId: w.staffId };
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  const visit = (memberId: string, enteredAt: Date, exitedAt: Date | null, source: 'COUNTER' | 'CLASS' = 'COUNTER') =>
    prisma.visit.create({ data: { tenantId: w.tenantId, branchId: w.branchId, memberId, enteredAt, exitedAt, source } });

  it('checks a member in and out at the counter', async () => {
    const [a] = await createMembers(w, 1);
    const m = await prisma.member.findUniqueOrThrow({ where: { id: a.memberId } });
    const found = await api(t, 'GET', `/admin/members?q=${m.phone.slice(-6)}`, staff);
    expect(found.status).toBe(200);
    expect(found.body).toEqual([expect.objectContaining({ id: a.memberId, openVisit: null })]);

    const v = await api(t, 'POST', `/admin/branches/${w.branchId}/visits`, staff, { memberId: a.memberId });
    expect(v.status).toBe(201);
    expect(v.body).toMatchObject({ memberId: a.memberId, source: 'COUNTER', exitedAt: null });
    expect((await api(t, 'POST', `/admin/branches/${w.branchId}/visits`, staff, { memberId: a.memberId })).body.code).toBe('ALREADY_INSIDE');

    const inside = await api(t, 'GET', `/admin/branches/${w.branchId}/visits/inside`, staff);
    expect(inside.body).toMatchObject({ count: 1, visits: [{ id: v.body.id, member: { id: a.memberId } }] });
    expect((await api(t, 'GET', `/admin/members?q=${m.phone}`, staff)).body[0].openVisit).toMatchObject({ id: v.body.id, branchId: w.branchId });

    const out = await api(t, 'POST', `/admin/visits/${v.body.id}/exit`, staff);
    expect(out.status).toBe(200);
    expect((await api(t, 'POST', `/admin/visits/${v.body.id}/exit`, staff)).body.code).toBe('VISIT_ALREADY_CLOSED');
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/visits/inside`, staff)).body.count).toBe(0);

    // another brand can't see or close it
    expect((await api(t, 'POST', `/admin/visits/${v.body.id}/exit`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(404);
    await prisma.member.update({ where: { id: a.memberId }, data: { status: 'SUSPENDED' } });
    expect((await api(t, 'POST', `/admin/branches/${w.branchId}/visits`, staff, { memberId: a.memberId })).body.code).toBe('MEMBER_INACTIVE');
  });

  it('closes a forgotten check-out at entry + 4h and stops counting it', async () => {
    const [a] = await createMembers(w, 1);
    const old = await visit(a.memberId, addHours(new Date(), -5), null);
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/visits/inside`, staff)).body.count).toBe(0);
    expect((await api(t, 'POST', `/admin/branches/${w.branchId}/visits`, staff, { memberId: a.memberId })).status).toBe(201);
    const closed = await prisma.visit.findUniqueOrThrow({ where: { id: old.id } });
    expect(closed.exitedAt!.getTime()).toBe(old.enteredAt.getTime() + 4 * 3_600_000);
  });

  it('records a class entry when a booking is redeemed around class time only', async () => {
    const soon = await createSession(w, { startInHours: 0.5 });
    const later = await createSession(w, { startInHours: 48 });
    const [a] = await createMembers(w, 1);
    const who = { tenantId: w.tenantId, memberId: a.memberId };
    const b1 = await book(t, who, { sessionId: later.id, paymentSource: 'WALLET', walletId: a.walletId });
    expect((await api(t, 'POST', `/admin/bookings/${b1.body.id}/redeem`, staff)).status).toBe(200);
    expect(await prisma.visit.count({ where: { tenantId: w.tenantId, memberId: a.memberId } })).toBe(0);

    const b2 = await book(t, who, { sessionId: soon.id, paymentSource: 'WALLET', walletId: a.walletId });
    expect((await api(t, 'POST', `/admin/bookings/${b2.body.id}/redeem`, staff)).status).toBe(200);
    const v = await prisma.visit.findMany({ where: { tenantId: w.tenantId, memberId: a.memberId } });
    expect(v).toEqual([expect.objectContaining({ source: 'CLASS', exitedAt: null, staffId: w.staffId })]);
  });

  it('day insights: entries, unique members, peak, hourly, vs the same weekday last week', async () => {
    const day = localDate(addDays(new Date(), -10), TZ);
    const at = (d: string, hhmm: string) => zonedInstant(d, hhmm, TZ);
    const [a, b, c] = await createMembers(w, 3);
    await visit(a.memberId, at(day, '09:00'), at(day, '10:30'));
    await visit(b.memberId, at(day, '09:30'), at(day, '11:00'), 'CLASS');
    await visit(c.memberId, at(day, '18:00'), null); // never checked out → counts 4h
    await visit(a.memberId, at(day, '19:00'), at(day, '20:00')); // second visit, same member
    const lastWeek = localDate(addDays(at(day, '12:00'), -7), TZ);
    await visit(a.memberId, at(lastWeek, '07:00'), at(lastWeek, '08:00'));
    await visit(b.memberId, at(lastWeek, '07:15'), at(lastWeek, '08:00'));

    const r = await api(t, 'GET', `/admin/branches/${w.branchId}/traffic/day?date=${day}`, staff);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      date: day,
      isToday: false,
      visits: 4,
      uniqueMembers: 3,
      avgStayMinutes: Math.round((90 + 90 + 240 + 60) / 4),
      sources: { COUNTER: 3, CLASS: 1 },
      compare: { date: lastWeek, visits: 2, uniqueMembers: 2, visitsChangePct: 100, uniqueChangePct: 50 },
    });
    expect(r.body.peak).toEqual({ inside: 2, at: at(day, '09:30').toISOString() });
    expect(r.body.timeline).toHaveLength(96);
    expect(r.body.timeline[19 * 4]).toMatchObject({ inside: 2 }); // 19:00: c (18:00–22:00) and a
    expect(r.body.hourly[9].entries).toBe(2);
    expect(r.body.hourly[18].entries).toBe(1);
    expect(r.body.compare.timeline[7 * 4 + 1]).toBe(2);

    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/traffic/day?date=2026-02-31`, staff)).status).toBe(400);
  });

  it('month insights: daily series, new vs returning, weekday × hour, top members, vs last month', async () => {
    // a fresh branch so earlier tests don't add to the counts
    const branchId = (await prisma.branch.create({ data: { tenantId: w.tenantId, name: 'Month branch' } })).id;
    await prisma.staffBranch.create({ data: { tenantId: w.tenantId, staffId: w.staffId, branchId } });
    const v = (memberId: string, d: string, hhmm: string) => {
      const enteredAt = zonedInstant(d, hhmm, TZ);
      return prisma.visit.create({ data: { tenantId: w.tenantId, branchId, memberId, source: 'COUNTER', enteredAt, exitedAt: addHours(enteredAt, 1) } });
    };
    const [a, b, c] = await createMembers(w, 3);
    // 2026-03 (31 days, 2026-03-02 is a Monday); a visited before, in February
    await v(a.memberId, '2026-02-10', '08:00');
    await v(a.memberId, '2026-03-02', '07:00');
    await v(b.memberId, '2026-03-02', '07:30');
    await v(a.memberId, '2026-03-09', '07:10');
    await v(c.memberId, '2026-03-20', '19:00');

    const r = await api(t, 'GET', `/admin/branches/${branchId}/traffic/month?month=2026-03`, staff);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      month: '2026-03',
      isCurrent: false,
      daysElapsed: 31,
      visits: 4,
      uniqueMembers: 3,
      newMembers: 2,
      returningMembers: 1,
      busiestDay: { date: '2026-03-02', visits: 2 },
      peak: { inside: 2, date: '2026-03-02' },
      compare: { month: '2026-02', sameSpan: false, visits: 1, uniqueMembers: 1, visitsChangePct: 300 },
    });
    expect(r.body.daily).toHaveLength(31);
    expect(r.body.daily[1]).toMatchObject({ date: '2026-03-02', visits: 2, uniqueMembers: 2, peak: 2 });
    // March 2026 has five Mondays: 3 Monday 07:xx entries / 5
    expect(r.body.weekdayHour[1][7]).toBe(0.6);
    expect(r.body.topMembers[0]).toMatchObject({ id: a.memberId, visits: 2 });

    expect((await api(t, 'GET', `/admin/branches/${branchId}/traffic/month?month=2026-13`, staff)).status).toBe(400);
  });

  it('needs traffic.view and visits.manage', async () => {
    const role = await prisma.role.create({ data: { tenantId: w.tenantId, name: 'coach-only', permissions: ['session:read'] } });
    const s = await prisma.staff.create({ data: { tenantId: w.tenantId, roleId: role.id, name: 'c', email: `c@${w.tenantId}` } });
    await prisma.staffBranch.create({ data: { tenantId: w.tenantId, staffId: s.id, branchId: w.branchId } });
    const who = { tenantId: w.tenantId, staffId: s.id };
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/traffic/day`, who)).status).toBe(403);
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/traffic/month`, who)).status).toBe(403);
    expect((await api(t, 'GET', '/admin/members?q=09', who)).status).toBe(403);
    // reading who is inside only needs the branch
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/visits/inside`, who)).status).toBe(200);
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/traffic/day`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(401);
  });
});
