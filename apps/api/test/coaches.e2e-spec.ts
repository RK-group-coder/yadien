import { api, createWorld, prisma, startApp, TestApp, World } from './helpers';

describe('available coaches for a slot', () => {
  let t: TestApp;
  let w: World;
  const HOUR = 3_600_000;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('COACH');
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('lists only coaches on shift covering the slot, free at that time, and qualified', async () => {
    const slotStart = new Date(Math.ceil((Date.now() + 72 * HOUR) / HOUR) * HOUR);
    const slotEnd = new Date(slotStart.getTime() + HOUR);
    const mk = async (name: string, type: 'STAFF' | 'FREELANCE', shift: [Date, Date] | null, qualified = true) => {
      const c = await prisma.coach.create({ data: { tenantId: w.tenantId, name, type } });
      await prisma.coachBranch.create({ data: { tenantId: w.tenantId, coachId: c.id, branchId: w.branchId } });
      if (shift) await prisma.coachShift.create({ data: { tenantId: w.tenantId, branchId: w.branchId, coachId: c.id, startAt: shift[0], endAt: shift[1] } });
      if (qualified) await prisma.coachCourseCategory.create({ data: { tenantId: w.tenantId, coachId: c.id, categoryId: w.categoryId } });
      return c;
    };
    const free = await mk('A-free', 'FREELANCE', [new Date(slotStart.getTime() - HOUR), new Date(slotEnd.getTime() + HOUR)]);
    const busy = await mk('B-busy', 'STAFF', [new Date(slotStart.getTime() - HOUR), new Date(slotEnd.getTime() + HOUR)]);
    await mk('C-offduty', 'STAFF', null);
    await mk('D-partial-shift', 'FREELANCE', [new Date(slotStart.getTime() + 30 * 60_000), slotEnd]);
    const unqualified = await mk('E-unqualified', 'FREELANCE', [slotStart, slotEnd], false);

    // B teaches a session overlapping the slot (starts 30 min before, 50 min long)
    await prisma.session.create({
      data: {
        tenantId: w.tenantId, branchId: w.branchId, courseId: w.courseId, coachId: busy.id, roomId: w.roomId,
        startAt: new Date(slotStart.getTime() - 30 * 60_000), minutes: 50, capacity: 1,
        publishAt: new Date(), bookingOpenAt: new Date(),
      },
    });
    // a CANCELLED session does not block the free coach
    await prisma.session.create({
      data: {
        tenantId: w.tenantId, branchId: w.branchId, courseId: w.courseId, coachId: free.id, roomId: w.roomId,
        startAt: slotStart, minutes: 60, capacity: 1, status: 'CANCELLED',
        publishAt: new Date(), bookingOpenAt: new Date(),
      },
    });

    const q = `startAt=${slotStart.toISOString()}&minutes=60`;
    const all = await api(t, 'GET', `/branches/${w.branchId}/available-coaches?${q}`, { tenantId: w.tenantId });
    expect(all.status).toBe(200);
    const names = all.body.map((c: any) => c.name);
    expect(names).toEqual(expect.arrayContaining(['A-free', 'E-unqualified']));
    expect(names).not.toContain('B-busy');
    expect(names).not.toContain('C-offduty');
    expect(names).not.toContain('D-partial-shift');

    const filtered = await api(t, 'GET', `/branches/${w.branchId}/available-coaches?${q}&categoryId=${w.categoryId}`, { tenantId: w.tenantId });
    const fnames = filtered.body.map((c: any) => c.name);
    expect(fnames).toContain('A-free');
    expect(fnames).not.toContain(unqualified.name);
  });
});
