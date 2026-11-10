import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AppError, badRequest, notFound } from '../common/errors';
import { requirePermission, requireStaffBranch } from '../common/permissions';
import { addDays, isYmd, localDate, zonedInstant } from '../common/time';
import { normalizeBranchName } from '../common/branch';

/** Coach reads are principal-scoped on the server, never filtered from an admin payload in the UI. */
@Injectable()
export class CoachWorkspaceService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService) {}

  async identity(tenantId: string, staffId: string) {
    await requirePermission(this.prisma.db, tenantId, staffId, 'coach.workspace');
    const coach = await this.prisma.db.coach.findFirst({
      where: { tenantId, staffId, active: true, staff: { active: true, tenantId } },
      include: {
        staff: { select: { id: true, name: true } },
        tenant: { select: { name: true } },
        categories: { where: { tenantId }, select: { category: { select: { id: true, name: true } } } },
        branches: {
          where: { tenantId, branch: { tenantId, staffBranches: { some: { tenantId, staffId } } } },
          select: { branch: { select: { id: true, name: true } } },
        },
      },
    });
    if (!coach) throw new AppError(403, 'COACH_ACCOUNT_REQUIRED', '此帳號尚未連結有效教練身份');
    return coach;
  }

  async scope(tenantId: string, staffId: string, branchId: string) {
    const coach = await this.identity(tenantId, staffId);
    await requireStaffBranch(this.prisma.db, tenantId, staffId, branchId);
    if (!coach.branches.some((b) => b.branch.id === branchId)) throw notFound('COACH_NOT_AT_BRANCH');
    const { timezone } = await this.settings.effective(tenantId, branchId);
    return { coach, timezone };
  }

  async me(tenantId: string, staffId: string) {
    const c = await this.identity(tenantId, staffId);
    return {
      staff: c.staff!,
      coach: { id: c.id, name: c.name, type: c.type, avatarUrl: c.avatarUrl, photoUrl: c.photoUrl, categories: c.categories.map((x) => x.category) },
      tenantName: c.tenant.name,
      branches: await Promise.all(c.branches.map(async ({ branch }) => ({
        id: branch.id, name: normalizeBranchName(branch.name, c.tenant.name),
        timezone: (await this.settings.effective(tenantId, branch.id)).timezone,
      }))),
    };
  }

  async sessions(tenantId: string, staffId: string, branchId: string, from?: string, to?: string) {
    const { coach, timezone } = await this.scope(tenantId, staffId, branchId);
    const first = from ?? localDate(new Date(), timezone);
    const last = to ?? first;
    if (!isYmd(first) || !isYmd(last) || last < first) throw badRequest('INVALID_INPUT', '日期需為有效的 YYYY-MM-DD，且結束日不得早於開始日');
    const lo = zonedInstant(first, '00:00', timezone);
    const hiDay = addDays(new Date(`${last}T12:00:00Z`), 1).toISOString().slice(0, 10);
    const hi = zonedInstant(hiDay, '00:00', timezone);
    if (hi.getTime() - lo.getTime() > 63 * 86_400_000) throw badRequest('INVALID_INPUT', '一次最多查詢 62 天');
    // Compare calendar dates rather than timezone offsets at DST boundaries.
    if ((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000 >= 62) throw badRequest('INVALID_INPUT', '一次最多查詢 62 天');
    const rows = await this.prisma.db.session.findMany({
      where: { tenantId, branchId, coachId: coach.id, startAt: { gte: lo, lt: hi } },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true, startAt: true, minutes: true, status: true, capacity: true, bookedCount: true,
        course: { select: { name: true, type: true, category: { select: { code: true, name: true } } } },
        room: { select: { name: true, tier: true } },
        bookings: { where: { tenantId }, orderBy: { createdAt: 'asc' }, select: { id: true, status: true, member: { select: { id: true, name: true, phone: true } } } },
      },
    });
    return { from: first, to: last, timezone, sessions: rows.map((s) => ({
      ...s, course: s.course.name, courseType: s.course.type, category: s.course.category,
      bookings: s.bookings.map((b) => ({ ...b, member: { ...b.member, phone: maskPhone(b.member.phone) } })),
    })) };
  }

  async students(tenantId: string, staffId: string, branchId: string) {
    const { coach, timezone } = await this.scope(tenantId, staffId, branchId);
    const scope = { tenantId, branchId, session: { tenantId, branchId, coachId: coach.id } };
    const members = await this.prisma.db.member.findMany({
      where: { tenantId, bookings: { some: scope } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true, name: true, phone: true, status: true,
        bookings: {
          where: scope,
          orderBy: [{ session: { startAt: 'desc' } }, { id: 'asc' }],
          select: { id: true, status: true, session: { select: { id: true, status: true, startAt: true, minutes: true, course: { select: { name: true, type: true } } } } },
        },
      },
    });
    const now = Date.now();
    return { timezone, students: members.map((m) => {
      const active = m.bookings.filter((b) => b.status !== 'CANCELLED' && b.session.status !== 'CANCELLED');
      const past = active.filter((b) => b.session.startAt.getTime() <= now);
      const next = active.filter((b) => b.session.startAt.getTime() > now).sort((a, b) => a.session.startAt.getTime() - b.session.startAt.getTime());
      return {
        id: m.id, name: m.name, phone: maskPhone(m.phone), status: m.status,
        lastSessionAt: past[0]?.session.startAt ?? null, nextSessionAt: next[0]?.session.startAt ?? null,
        attendedCount: active.filter((b) => b.status === 'REDEEMED').length,
        bookedCount: active.filter((b) => b.status === 'BOOKED').length,
        history: m.bookings.slice(0, 30).map((b) => ({
          bookingId: b.id, status: b.status, sessionId: b.session.id, sessionStatus: b.session.status,
          startAt: b.session.startAt, minutes: b.session.minutes, course: b.session.course.name, courseType: b.session.course.type,
        })),
      };
    }) };
  }
}

function maskPhone(value: string) {
  return value.length >= 7 ? `${value.slice(0, 4)}***${value.slice(-3)}` : '***';
}
