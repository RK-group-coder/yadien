import { api, book, createMembers, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { addDays, localDate } from '../src/common/time';

const TZ = 'Asia/Taipei';
/** local date N days from now in the branch timezone */
const dayFromNow = (n: number) => localDate(addDays(new Date(), n), TZ);

/** 課程管理: course catalogue, weekly scheduling, session edits and booking rules. */
describe('course admin', () => {
  let t: TestApp;
  let w: World;
  let other: World;
  let staff: { tenantId: string; staffId: string };
  let desk: { tenantId: string; staffId: string };

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('COURSES');
    other = await createWorld('COURSES-OTHER');
    staff = { tenantId: w.tenantId, staffId: w.staffId };
    await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: w.coachId, categoryId: w.categoryId } });
    // front desk: may redeem, may not manage courses
    const role = await prisma.role.create({ data: { tenantId: w.tenantId, name: 'desk', permissions: ['booking:redeem'] } });
    const s = await prisma.staff.create({ data: { tenantId: w.tenantId, roleId: role.id, name: 'desk', email: `desk@${w.tenantId}` } });
    await prisma.staffBranch.create({ data: { tenantId: w.tenantId, staffId: s.id, branchId: w.branchId } });
    desk = { tenantId: w.tenantId, staffId: s.id };
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('lists the catalogue with rooms, coaches and whether the caller may edit', async () => {
    const r = await api(t, 'GET', `/admin/branches/${w.branchId}/courses`, staff);
    expect(r.status).toBe(200);
    expect(r.body.canEdit).toBe(true);
    const cat = r.body.categories.find((c: any) => c.id === w.categoryId);
    expect(cat.courses).toEqual([expect.objectContaining({ id: w.courseId, name: 'Burn', active: true, defaultMinSize: 1, upcomingSessions: 0 })]);
    expect(r.body.rooms).toEqual([expect.objectContaining({ id: w.roomId, capacity: 40 })]);
    expect(r.body.coaches).toEqual([expect.objectContaining({ id: w.coachId, categoryIds: [w.categoryId] })]);

    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/courses`, desk)).body.canEdit).toBe(false);
    // another brand's staff is not assigned to this branch
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/courses`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(401);
  });

  it('creates categories and courses, validates, and edits a course', async () => {
    const cat = await api(t, 'POST', '/admin/course-categories', staff, { name: '核心訓練' });
    expect(cat.status).toBe(201);
    expect(cat.body.code).toMatch(/^CAT_/);
    expect((await api(t, 'POST', '/admin/course-categories', staff, { name: '核心訓練' })).body.code).toBe('CATEGORY_NAME_TAKEN');

    const body = { name: '核心燃燒', categoryId: cat.body.id, type: 'GROUP', defaultMinutes: 45, defaultCapacity: 12, defaultMinSize: 4, description: '腹部與下背' };
    const c = await api(t, 'POST', '/admin/courses', staff, body);
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ name: '核心燃燒', defaultMinutes: 45, defaultCapacity: 12, defaultMinSize: 4, active: true });

    expect((await api(t, 'POST', '/admin/courses', staff, { ...body, defaultMinSize: 13 })).body.code).toBe('MIN_SIZE_OVER_CAPACITY');
    expect((await api(t, 'POST', '/admin/courses', staff, { ...body, name: '' })).status).toBe(400);
    expect((await api(t, 'POST', '/admin/courses', staff, { ...body, defaultMinutes: 2 })).status).toBe(400);
    expect((await api(t, 'POST', '/admin/courses', desk, body)).status).toBe(403);

    const u = await api(t, 'PATCH', `/admin/courses/${c.body.id}`, staff, { active: false, description: '' });
    expect(u.status).toBe(200);
    expect(u.body).toMatchObject({ active: false, description: null, defaultCapacity: 12 });
    expect((await api(t, 'PATCH', `/admin/courses/${c.body.id}`, staff, { defaultCapacity: 3 })).body.code).toBe('MIN_SIZE_OVER_CAPACITY');
    expect((await api(t, 'PATCH', `/admin/courses/${c.body.id}`, { tenantId: other.tenantId, staffId: other.staffId }, { name: 'x' })).status).toBe(404);
  });

  it('schedules a weekly series, skipping weeks where the coach is busy', async () => {
    const base = { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId, time: '10:00' };
    const first = dayFromNow(3);
    // week 3 is already taken by a single class
    const single = await api(t, 'POST', '/admin/schedule', staff, { ...base, date: dayFromNow(17), repeatWeeks: 1 });
    expect(single.status).toBe(201);
    expect(single.body).toMatchObject({ seriesId: null, skipped: [] });

    const r = await api(t, 'POST', '/admin/schedule', staff, { ...base, date: first, repeatWeeks: 3, capacity: 10, minSize: 2 });
    expect(r.status).toBe(201);
    expect(r.body.created).toHaveLength(2);
    expect(r.body.skipped).toEqual([expect.objectContaining({ reason: 'COACH_BUSY' })]);
    const rows = await prisma.session.findMany({ where: { tenantId: w.tenantId, seriesId: r.body.seriesId }, orderBy: { startAt: 'asc' } });
    expect(rows.map((s) => [localDate(s.startAt, TZ), s.capacity, s.minSize, s.minutes])).toEqual([
      [first, 10, 2, 60],
      [dayFromNow(10), 10, 2, 60],
    ]);
    // booking opens 7 days before, published 30 days before (tenant settings)
    expect(rows[0].bookingOpenAt.getTime()).toBe(rows[0].startAt.getTime() - 7 * 86_400_000);

    // the same slot again: every week is taken
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, date: first, repeatWeeks: 1 })).body.code).toBe('COACH_BUSY');
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, date: first, time: '10:00', repeatWeeks: 13 })).status).toBe(400);
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, date: dayFromNow(4), capacity: 41 })).body.code).toBe('CAPACITY_EXCEEDS_ROOM');
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, date: dayFromNow(-2) })).body.code).toBe('IN_PAST');
    expect((await api(t, 'POST', '/admin/schedule', desk, { ...base, date: dayFromNow(4) })).status).toBe(403);

    const sched = await api(t, 'GET', `/admin/branches/${w.branchId}/schedule?from=${first}&days=14`, staff);
    expect(sched.status).toBe(200);
    expect(sched.body.sessions.map((s: any) => s.id)).toEqual(r.body.created.map((c: any) => c.id));
    expect(sched.body.sessions[0]).toMatchObject({ course: { id: w.courseId }, coach: { id: w.coachId }, room: { id: w.roomId }, seriesId: r.body.seriesId });
  });

  it('schedules selected weekdays for N weeks in five-minute lengths', async () => {
    const upcoming = dayFromNow(25);
    const weekday = new Date(`${upcoming}T00:00:00Z`).getUTCDay();
    const firstSunday = new Date(Date.parse(`${upcoming}T00:00:00Z`) + ((7 - weekday) % 7) * 86_400_000).toISOString().slice(0, 10);
    const after = (days: number) => new Date(Date.parse(`${firstSunday}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const base = { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId, date: firstSunday, time: '16:35', minutes: 65 };
    const r = await api(t, 'POST', '/admin/schedule', staff, { ...base, weekdays: [0, 2, 4], repeatWeeks: 2 });
    expect(r.status).toBe(201);
    expect(r.body.created).toHaveLength(6);
    expect(r.body.skipped).toEqual([]);
    const rows = await prisma.session.findMany({ where: { tenantId: w.tenantId, seriesId: r.body.seriesId }, orderBy: { startAt: 'asc' } });
    expect(rows.map((s) => [localDate(s.startAt, TZ), s.minutes])).toEqual([0, 2, 4, 7, 9, 11].map((days) => [after(days), 65]));

    const partial = await api(t, 'POST', '/admin/schedule', staff, { ...base, date: after(2), time: '18:00', weekdays: [0, 2], repeatWeeks: 2 });
    expect(partial.status).toBe(201);
    expect(partial.body.created.map((s: any) => localDate(new Date(s.startAt), TZ))).toEqual([after(2), after(7), after(9), after(14)]);
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, time: '19:00', weekdays: [0, 0], repeatWeeks: 2 })).status).toBe(400);
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, time: '19:00', weekdays: [], repeatWeeks: 2 })).status).toBe(400);
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, time: '19:00', minutes: 62 })).status).toBe(400);
    expect((await api(t, 'PATCH', `/admin/sessions/${r.body.created[0].id}`, staff, { minutes: 62 })).status).toBe(400);
    expect((await api(t, 'PATCH', `/admin/sessions/${r.body.created[0].id}`, staff, { minutes: 70 })).body.minutes).toBe(70);
  });

  it('refuses inactive courses and coaches without the category', async () => {
    const off = await prisma.course.create({ data: { tenantId: w.tenantId, categoryId: w.categoryId, name: 'Old', type: 'GROUP', active: false } });
    const hyrox = await prisma.course.create({ data: { tenantId: w.tenantId, categoryId: w.otherCategoryId, name: 'HYROX', type: 'GROUP' } });
    const base = { branchId: w.branchId, coachId: w.coachId, roomId: w.roomId, date: dayFromNow(5), time: '15:00' };
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, courseId: off.id })).body.code).toBe('COURSE_INACTIVE');
    expect((await api(t, 'POST', '/admin/schedule', staff, { ...base, courseId: hyrox.id })).body.code).toBe('COACH_NOT_QUALIFIED');
  });

  it('edits a class: capacity never below bookings, time only while nobody has booked', async () => {
    const base = { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId };
    const r = await api(t, 'POST', '/admin/schedule', staff, { ...base, date: dayFromNow(2), time: '20:00', capacity: 5 });
    const id = r.body.created[0].id;
    const free = (await api(t, 'POST', '/admin/schedule', staff, { ...base, date: dayFromNow(9), time: '20:00' })).body.created[0].id;
    const [a, b] = await createMembers(w, 2);
    for (const m of [a, b]) {
      expect((await book(t, { tenantId: w.tenantId, memberId: m.memberId }, { sessionId: id, paymentSource: 'WALLET', walletId: m.walletId })).status).toBe(201);
    }
    expect((await api(t, 'PATCH', `/admin/sessions/${id}`, staff, { capacity: 1 })).body.code).toBe('CAPACITY_BELOW_BOOKED');
    expect((await api(t, 'PATCH', `/admin/sessions/${id}`, staff, { capacity: 2, minSize: 2 })).body).toMatchObject({ capacity: 2, minSize: 2 });
    expect((await api(t, 'PATCH', `/admin/sessions/${id}`, staff, { date: dayFromNow(2), time: '21:00' })).body.code).toBe('SESSION_HAS_BOOKINGS');
    expect((await api(t, 'PATCH', `/admin/sessions/${id}`, staff, { minutes: 90 })).body.code).toBe('SESSION_HAS_BOOKINGS');

    const moved = await api(t, 'PATCH', `/admin/sessions/${free}`, staff, { date: dayFromNow(9), time: '06:30' });
    expect(moved.status).toBe(200);
    const start = new Date(moved.body.startAt).getTime();
    expect(new Date(moved.body.bookingOpenAt).getTime()).toBe(start - 7 * 86_400_000);
    // the old 20:00 slot is free again; moving onto the booked 20:00 class two days out would clash
    expect((await api(t, 'PATCH', `/admin/sessions/${free}`, staff, { date: dayFromNow(2), time: '20:30' })).body.code).toBe('COACH_BUSY');
    expect((await api(t, 'PATCH', `/admin/sessions/${free}`, staff, {})).status).toBe(400);
  });

  it('reads and overrides the branch booking rules, optionally moving future classes', async () => {
    const r = await api(t, 'GET', `/admin/branches/${w.branchId}/rules`, staff);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      effective: { bookingOpenDays: 7, publishDays: 30, cancelDeadlineHours: 12 },
      tenant: { bookingOpenDays: 7, publishDays: 30, cancelDeadlineHours: 12 },
      branch: { bookingOpenDays: null, publishDays: null, cancelDeadlineHours: null },
    });
    // a class 20 days out: booking opens in 13 days — not open yet, so it follows the new rule
    const later = (await api(t, 'POST', '/admin/schedule', staff, { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId, date: dayFromNow(20), time: '08:00' })).body.created[0];

    const u = await api(t, 'PATCH', `/admin/branches/${w.branchId}/rules`, staff, { bookingOpenDays: 3, cancelDeadlineHours: 6, applyToFuture: true });
    expect(u.status).toBe(200);
    expect(u.body.effective).toMatchObject({ bookingOpenDays: 3, publishDays: 30, cancelDeadlineHours: 6 });
    expect(u.body.sessionsUpdated).toBeGreaterThan(0);
    const s = await prisma.session.findUniqueOrThrow({ where: { id: later.id } });
    expect(s.bookingOpenAt.getTime()).toBe(s.startAt.getTime() - 3 * 86_400_000);

    expect((await api(t, 'PATCH', `/admin/branches/${w.branchId}/rules`, staff, { publishDays: 2 })).body.code).toBe('PUBLISH_BEFORE_OPEN');
    expect((await api(t, 'PATCH', `/admin/branches/${w.branchId}/rules`, staff, { cancelDeadlineHours: -1 })).status).toBe(400);
    expect((await api(t, 'PATCH', `/admin/branches/${w.branchId}/rules`, desk, { cancelDeadlineHours: 1 })).status).toBe(403);
    // back to inheriting
    const back = await api(t, 'PATCH', `/admin/branches/${w.branchId}/rules`, staff, { bookingOpenDays: null, cancelDeadlineHours: null });
    expect(back.body.effective).toMatchObject({ bookingOpenDays: 7, cancelDeadlineHours: 12 });
  });

  it('manages coaches: 館內常駐 / 自由教練, categories, active', async () => {
    const c = await api(t, 'POST', `/admin/branches/${w.branchId}/coaches`, staff, { name: '小安', type: 'FREELANCE', categoryIds: [w.categoryId, w.otherCategoryId] });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ name: '小安', type: 'FREELANCE', active: true });
    expect((await api(t, 'POST', `/admin/branches/${w.branchId}/coaches`, staff, { name: 'x', type: 'BOSS' })).status).toBe(400);
    expect((await api(t, 'POST', `/admin/branches/${w.branchId}/coaches`, desk, { name: 'x', type: 'STAFF' })).status).toBe(403);

    const u = await api(t, 'PATCH', `/admin/coaches/${c.body.id}`, staff, { type: 'STAFF', categoryIds: [w.otherCategoryId], active: false });
    expect(u.body).toMatchObject({ type: 'STAFF', active: false });
    const list = await api(t, 'GET', `/admin/branches/${w.branchId}/coaches`, staff);
    expect(list.body.coaches.find((x: any) => x.id === c.body.id)).toMatchObject({ type: 'STAFF', active: false, categoryIds: [w.otherCategoryId], upcomingSessions: 0 });
    expect(list.body.coaches.find((x: any) => x.id === w.coachId).upcomingSessions).toBeGreaterThan(0);
    // inactive coaches are not offered for scheduling
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/courses`, staff)).body.coaches.map((x: any) => x.id)).not.toContain(c.body.id);
    expect((await api(t, 'PATCH', `/admin/coaches/${c.body.id}`, { tenantId: other.tenantId, staffId: other.staffId }, { name: 'y' })).status).toBe(404);
  });

  it('marks a substitute (代課) and clears it when handed back', async () => {
    const sub = await prisma.coach.create({ data: { tenantId: w.tenantId, name: 'Sub', type: 'FREELANCE' } });
    await prisma.coachBranch.create({ data: { tenantId: w.tenantId, coachId: sub.id, branchId: w.branchId } });
    await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: sub.id, categoryId: w.categoryId } });
    const id = (await api(t, 'POST', '/admin/schedule', staff, { branchId: w.branchId, courseId: w.courseId, coachId: w.coachId, roomId: w.roomId, date: dayFromNow(6), time: '13:00' })).body.created[0].id;
    expect((await api(t, 'PATCH', `/admin/sessions/${id}`, staff, { coachId: sub.id })).body).toMatchObject({ coachId: sub.id, originalCoachId: w.coachId });
    expect((await api(t, 'PATCH', `/admin/sessions/${id}`, staff, { coachId: w.coachId })).body).toMatchObject({ coachId: w.coachId, originalCoachId: null });
  });

  it('lists bookings with counts, and members', async () => {
    const day = dayFromNow(2);
    const r = await api(t, 'GET', `/admin/branches/${w.branchId}/bookings?from=${day}&to=${day}`, staff);
    expect(r.status).toBe(200);
    expect(r.body.stats).toMatchObject({ total: 2, active: 2, cancelled: 0, attended: 0, noShow: 0 });
    expect(r.body.rows[0]).toMatchObject({ status: 'BOOKED', payment: { source: 'WALLET', name: '團課點數' }, session: { course: 'Burn', courseType: 'GROUP' } });
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/bookings?from=${day}&to=${day}&type=PRIVATE`, staff)).body.stats.total).toBe(0);
    expect((await api(t, 'GET', `/admin/branches/${w.branchId}/bookings?from=${day}&to=2020-01-01`, staff)).status).toBe(400);

    const m = await api(t, 'GET', '/admin/member-list', staff);
    expect(m.status).toBe(200);
    expect(m.body.counts.all).toBeGreaterThanOrEqual(2);
    expect(m.body.rows[0]).toEqual(expect.objectContaining({ wallets: expect.any(Array), inside: false }));
    expect((await api(t, 'GET', '/admin/member-list', { tenantId: other.tenantId, staffId: other.staffId })).body.counts.all).toBe(0);
  });
});
