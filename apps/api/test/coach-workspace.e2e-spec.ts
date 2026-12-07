import { randomUUID } from 'node:crypto';
import { api, createMembers, createWorld, prisma, startApp, TestApp, World } from './helpers';
import { localDate, quotaPeriod, zonedInstant } from '../src/common/time';

describe('coach workspace scope and immutable monthly compensation', () => {
  let t: TestApp;
  let w: World;
  let otherTenant: World;
  let coachStaff: string;
  let otherCoach: string;
  let otherBranch: string;
  let sessionId: string;
  let ownStudent: string;
  let hiddenStudent: string;
  let pastMonth: string;
  let anotherMonth: string;
  const tz = 'Asia/Taipei';
  let base: string;

  const request = async (method: string, path: string, staffId: string, body?: unknown, tenantId = w.tenantId) => {
    const response = await fetch(t.baseUrl + path, {
      method, headers: { 'content-type': 'application/json', 'x-tenant-id': tenantId, 'x-staff-id': staffId },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('COACH-WORKSPACE');
    otherTenant = await createWorld('OTHER-COACH-TENANT');
    const role = await prisma.role.create({ data: { tenantId: w.tenantId, name: 'coach', permissions: ['coach.workspace'] } });
    const staff = await prisma.staff.create({ data: { tenantId: w.tenantId, roleId: role.id, name: 'coach account', email: `${randomUUID()}@coach.test` } });
    coachStaff = staff.id;
    await prisma.staffBranch.create({ data: { tenantId: w.tenantId, staffId: coachStaff, branchId: w.branchId } });
    await prisma.coach.update({ where: { id: w.coachId }, data: { staffId: coachStaff } });
    const c = await prisma.coach.create({ data: { tenantId: w.tenantId, name: 'Other coach', type: 'FREELANCE' } });
    otherCoach = c.id;
    await prisma.coachBranch.create({ data: { tenantId: w.tenantId, coachId: c.id, branchId: w.branchId } });
    const branch = await prisma.branch.create({ data: { tenantId: w.tenantId, name: 'unassigned branch' } });
    otherBranch = branch.id;
    const today = new Date(`${localDate(new Date(), tz)}T12:00:00Z`);
    pastMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    anotherMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 2, 1)).toISOString().slice(0, 7);
    const members = await createMembers(w, 4);
    ownStudent = members[0].memberId;
    hiddenStudent = members[3].memberId;
    const mkSession = async (day: number, coachId = w.coachId, status: 'NORMAL' | 'CANCELLED' = 'NORMAL', month = pastMonth) => prisma.session.create({ data: {
      tenantId: w.tenantId, branchId: w.branchId, courseId: w.courseId, coachId, roomId: w.roomId,
      startAt: zonedInstant(`${month}-${String(day).padStart(2, '0')}`, '10:00', tz), minutes: 50, capacity: 20,
      status, publishAt: new Date(0), bookingOpenAt: new Date(0),
    } });
    const makeBooking = async (sid: string, index: number, status: 'BOOKED' | 'CANCELLED' | 'REDEEMED') => prisma.booking.create({ data: {
      tenantId: w.tenantId, branchId: w.branchId, sessionId: sid, memberId: members[index].memberId,
      paymentSource: 'WALLET', walletId: members[index].walletId, status, idempotencyKey: randomUUID(),
    } });
    const eligible = await mkSession(5);
    sessionId = eligible.id;
    await makeBooking(eligible.id, 0, 'REDEEMED');
    await makeBooking(eligible.id, 1, 'REDEEMED');
    await makeBooking(eligible.id, 2, 'CANCELLED');
    const noShow = await mkSession(6);
    await makeBooking(noShow.id, 0, 'BOOKED');
    const cancelled = await mkSession(7, w.coachId, 'CANCELLED');
    await makeBooking(cancelled.id, 0, 'REDEEMED');
    const notMine = await mkSession(8, otherCoach);
    await makeBooking(notMine.id, 3, 'REDEEMED');
    const previous = await mkSession(5, w.coachId, 'NORMAL', anotherMonth);
    await makeBooking(previous.id, 0, 'REDEEMED');
    base = `/admin/branches/${w.branchId}/coach-payroll`;
  });

  afterAll(async () => { await t.close(); await prisma.$disconnect(); });

  it('resolves only the authenticated coach, never an arbitrary requested coach ID', async () => {
    const me = await request('GET', '/coach/me', coachStaff);
    expect(me.status).toBe(200);
    expect(me.body.coach.id).toBe(w.coachId);
    expect(me.body.branches.map((b: any) => b.id)).toEqual([w.branchId]);
    expect((await request('GET', '/coach/me', w.staffId)).status).toBe(403);
    expect((await request('GET', '/coach/me', coachStaff, undefined, otherTenant.tenantId)).status).toBe(401);
    expect((await api(t, 'GET', '/coach/me', { tenantId: w.tenantId })).status).toBe(401);
  });

  it('returns only own sessions and students, masks phones, excludes unrelated member fields', async () => {
    const result = await request('GET', `/coach/branches/${w.branchId}/sessions?from=${pastMonth}-01&to=${pastMonth}-28&coachId=${otherCoach}`, coachStaff);
    expect(result.status).toBe(200);
    expect(result.body.sessions).toHaveLength(3);
    expect(result.body.sessions.flatMap((s: any) => s.bookings).some((b: any) => b.member.id === hiddenStudent)).toBe(false);
    const student = result.body.sessions.find((s: any) => s.id === sessionId).bookings[0].member;
    expect(student.phone).toContain('***');
    expect(Object.keys(student).sort()).toEqual(['id', 'name', 'phone']);
    const students = await request('GET', `/coach/branches/${w.branchId}/students`, coachStaff);
    expect(students.status).toBe(200);
    expect(students.body.students.map((m: any) => m.id)).toContain(ownStudent);
    expect(students.body.students.map((m: any) => m.id)).not.toContain(hiddenStudent);
    expect(students.body.students[0]).not.toHaveProperty('email');
    expect(students.body.students[0]).not.toHaveProperty('note');
    expect(students.body.students[0]).not.toHaveProperty('memberships');
  });

  it('denies unassigned branches and legacy admin access for coach-only accounts', async () => {
    expect((await request('GET', `/coach/branches/${otherBranch}/students`, coachStaff)).status).toBe(401);
    expect((await request('GET', `/coach/branches/${otherTenant.branchId}/students`, coachStaff)).status).toBe(401);
    expect((await request('GET', `/admin/branches/${w.branchId}/sessions`, coachStaff)).status).toBe(403);
    expect((await request('POST', `/admin/sessions/${sessionId}/cancel`, coachStaff)).status).toBe(403);
    expect((await request('GET', `${base}?month=${pastMonth}`, coachStaff)).status).toBe(403);
    expect((await request('GET', `/admin/branches/${otherBranch}/coach-payroll`, w.staffId)).status).toBe(401);
  });

  it('validates real dates, ranges and months', async () => {
    expect((await request('GET', `/coach/branches/${w.branchId}/sessions?from=2026-02-31`, coachStaff)).status).toBe(400);
    expect((await request('GET', `/coach/branches/${w.branchId}/sessions?from=2026-01-01&to=2026-04-01`, coachStaff)).status).toBe(400);
    for (const month of ['2026-13', 'hello', '2026-2', '1000-01']) expect((await request('GET', `${base}?month=${month}`, w.staffId)).status).toBe(400);
  });

  it('starts unconfigured and rejects invalid/unauthorized monetary inputs', async () => {
    const initial = await request('GET', `${base}?month=${pastMonth}`, w.staffId);
    const item = initial.body.coaches.find((c: any) => c.coach.id === w.coachId);
    expect(item.configured).toBe(false);
    expect(item.rule).toBeNull();
    expect(item.preview.total).toBe(0);
    expect((await request('POST', `${base}/${w.coachId}/finalize`, w.staffId, { month: pastMonth, previewToken: item.preview.previewToken })).body.code).toBe('PAYROLL_RULE_REQUIRED');
    const valid = { baseSalary: 30000, perSession: 500, perAttendee: 100 };
    for (const body of [{ ...valid, baseSalary: -1 }, { ...valid, perSession: 0.5 }, { ...valid, perAttendee: '100' }, { ...valid, perAttendee: 10000001 }, { ...valid, total: 2 }]) {
      expect((await request('PUT', `${base}/${w.coachId}/rule`, w.staffId, body)).status).toBe(400);
    }
    expect((await request('PUT', `${base}/${w.coachId}/rule`, coachStaff, valid)).status).toBe(403);
    expect((await request('PUT', `${base}/${otherTenant.coachId}/rule`, w.staffId, valid)).status).toBe(404);
    expect((await request('PUT', `${base}/${w.coachId}/rule`, w.staffId, valid)).status).toBe(200);
  });

  it('calculates only completed attended sessions, with coach isolation and stable preview tokens', async () => {
    const a = await request('GET', `${base}?month=${pastMonth}`, w.staffId);
    const item = a.body.coaches.find((c: any) => c.coach.id === w.coachId);
    expect(item.preview).toMatchObject({ baseSalary: 30000, sessionCount: 1, attendeeCount: 2, sessionAmount: 500, attendeeAmount: 200, total: 30700 });
    const own = await request('GET', `/coach/branches/${w.branchId}/payroll?month=${pastMonth}&coachId=${otherCoach}`, coachStaff);
    expect(own.status).toBe(200);
    expect(own.body.coach.id).toBe(w.coachId);
    expect(own.body.preview.previewToken).toBe(item.preview.previewToken);
  });

  it('rejects open months, altered amounts and stale confirmation previews', async () => {
    const old = await request('GET', `/coach/branches/${w.branchId}/payroll?month=${pastMonth}`, coachStaff);
    const token = old.body.preview.previewToken;
    expect((await request('POST', `${base}/${w.coachId}/finalize`, w.staffId, { month: quotaPeriod(new Date(), tz), previewToken: token })).body.code).toBe('PAYROLL_MONTH_OPEN');
    expect((await request('POST', `${base}/${w.coachId}/finalize`, w.staffId, { month: pastMonth, previewToken: token, total: 1 })).status).toBe(400);
    await request('PUT', `${base}/${w.coachId}/rule`, w.staffId, { baseSalary: 31000, perSession: 500, perAttendee: 100 });
    const stale = await request('POST', `${base}/${w.coachId}/finalize`, w.staffId, { month: pastMonth, previewToken: token });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('PAYROLL_PREVIEW_CHANGED');
  });

  it('finalizes one immutable snapshot despite concurrent requests, visible to its coach', async () => {
    const preview = await request('GET', `/coach/branches/${w.branchId}/payroll?month=${pastMonth}`, coachStaff);
    const body = { month: pastMonth, previewToken: preview.body.preview.previewToken };
    const results = await Promise.all([request('POST', `${base}/${w.coachId}/finalize`, w.staffId, body), request('POST', `${base}/${w.coachId}/finalize`, w.staffId, body)]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(1);
    const settlement = results.find((r) => r.status === 201)!.body;
    expect(settlement.total).toBe(31700);
    expect(await prisma.coachPaySettlement.count({ where: { tenantId: w.tenantId, coachId: w.coachId, month: pastMonth } })).toBe(1);
    await request('PUT', `${base}/${w.coachId}/rule`, w.staffId, { baseSalary: 1, perSession: 1, perAttendee: 1 });
    const after = await request('GET', `/coach/branches/${w.branchId}/payroll?month=${pastMonth}`, coachStaff);
    expect(after.body.settlement.total).toBe(31700);
    expect(after.body.settlement.perSession).toBe(500);
    await expect(prisma.coachPaySettlement.update({ where: { id: settlement.id }, data: { baseSalary: 32000, total: 32700 } })).rejects.toThrow('immutable');
    await expect(prisma.coachPaySettlement.delete({ where: { id: settlement.id } })).rejects.toThrow('immutable');
  });

  it('invalidates a pending preview when the attendance source changes', async () => {
    const preview = await request('GET', `/coach/branches/${w.branchId}/payroll?month=${anotherMonth}`, coachStaff);
    const booking = await prisma.booking.findFirstOrThrow({ where: { tenantId: w.tenantId, session: { coachId: w.coachId, startAt: { gte: zonedInstant(`${anotherMonth}-01`, '00:00', tz), lt: zonedInstant(`${pastMonth}-01`, '00:00', tz) } } } });
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED' } });
    expect((await request('POST', `${base}/${w.coachId}/finalize`, w.staffId, { month: anotherMonth, previewToken: preview.body.preview.previewToken })).body.code).toBe('PAYROLL_PREVIEW_CHANGED');
  });
});
