import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, notFound } from '../common/errors';
import { normalizeBranchName } from '../common/branch';
import { requireStaffBranch } from '../common/permissions';
import { addDays, isYmd, localDate, zonedInstant } from '../common/time';

/** Read side of the in-store staff page (排課表、預約名單). Writes stay in BookingService / OrdersService. */
@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** The signed-in staff member: role, permissions and the branches they work at. */
  async me(tenantId: string, staffId: string) {
    const s = await this.prisma.db.staff.findFirst({
      where: { id: staffId, tenantId },
      select: {
        id: true,
        name: true,
        role: { select: { name: true, permissions: true } },
        branches: { where: { tenantId }, select: { branch: { select: { id: true, name: true } } } },
        tenant: { select: { name: true } },
      },
    });
    if (!s) throw notFound('STAFF_NOT_FOUND');
    return {
      id: s.id,
      name: s.name,
      tenantName: s.tenant.name,
      role: s.role,
      branches: s.branches.map((b) => ({ ...b.branch, name: normalizeBranchName(b.branch.name, s.tenant.name) })),
    };
  }

  /**
   * Every session starting on a local date (default today) at a branch — cancelled and
   * unpublished ones included — with its roster (bookings of any status).
   */
  async daySessions(tenantId: string, branchId: string, date?: string) {
    const tz = (await this.settings.effective(tenantId, branchId)).timezone;
    if (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))) {
      throw badRequest('INVALID_INPUT', 'date must be YYYY-MM-DD');
    }
    const day = date ?? localDate(new Date(), tz);
    const from = zonedInstant(day, '00:00', tz);
    const rows = await this.prisma.db.session.findMany({
      where: { tenantId, branchId, startAt: { gte: from, lt: addDays(from, 1) } },
      orderBy: { startAt: 'asc' },
      include: {
        course: { select: { name: true, type: true, category: { select: { code: true, name: true } } } },
        coach: { select: { id: true, name: true, avatarUrl: true } },
        room: { select: { name: true, tier: true } },
        bookings: {
          where: { tenantId },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            status: true,
            paymentSource: true,
            cancelReason: true,
            createdAt: true,
            member: { select: { id: true, name: true, phone: true } },
          },
        },
      },
    });
    return {
      date: day,
      timezone: tz,
      sessions: rows.map((s) => ({
        id: s.id,
        startAt: s.startAt,
        minutes: s.minutes,
        status: s.status,
        course: s.course.name,
        courseType: s.course.type,
        category: s.course.category,
        coach: s.coach,
        room: s.room,
        capacity: s.capacity,
        bookedCount: s.bookedCount,
        minSize: s.minSize,
        bookings: s.bookings,
      })),
    };
  }

  /**
   * 預約列表: bookings of classes starting (by=start) or bookings made (by=created) in [from, to] local
   * days at a branch, with the counts shown above the list. No-show = still BOOKED after the class ended.
   */
  async bookingList(tenantId: string, staffId: string, branchId: string, o: { from?: string; to?: string; by?: string; type?: string }) {
    const db = this.prisma.db;
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const tz = (await this.settings.effective(tenantId, branchId)).timezone;
    const today = localDate(new Date(), tz);
    const from = o.from ?? today;
    const to = o.to ?? from;
    if (!isYmd(from) || !isYmd(to) || to < from) throw badRequest('INVALID_INPUT', 'from/to must be YYYY-MM-DD, from <= to');
    const lo = zonedInstant(from, '00:00', tz);
    const hi = zonedInstant(localDate(addDays(zonedInstant(to, '12:00', tz), 1), tz), '00:00', tz);
    if (hi.getTime() - lo.getTime() > 62 * 86_400_000) throw badRequest('INVALID_INPUT', 'at most 62 days');
    const by = o.by === 'created' ? 'created' : 'start';
    const type = o.type === 'GROUP' || o.type === 'PRIVATE' ? o.type : undefined;
    const rows = await db.booking.findMany({
      where: {
        tenantId,
        branchId,
        ...(by === 'created' ? { createdAt: { gte: lo, lt: hi } } : { session: { startAt: { gte: lo, lt: hi } } }),
        ...(type ? { session: { ...(by === 'start' ? { startAt: { gte: lo, lt: hi } } : {}), course: { type } } } : {}),
      },
      orderBy: by === 'created' ? { createdAt: 'desc' } : [{ session: { startAt: 'asc' } }, { createdAt: 'asc' }],
      take: 1000,
      select: {
        id: true, status: true, createdAt: true, cancelledAt: true, cancelReason: true, paymentSource: true,
        member: { select: { id: true, name: true, phone: true } },
        wallet: { select: { ticketType: { select: { name: true } } } },
        membership: { select: { passPlan: { select: { name: true } } } },
        session: { select: { id: true, startAt: true, minutes: true, status: true, course: { select: { name: true, type: true } }, coach: { select: { name: true } } } },
      },
    });
    const now = Date.now();
    const ended = (r: (typeof rows)[number]) => r.session.startAt.getTime() + r.session.minutes * 60_000 < now;
    const list = rows.map((r) => ({
      id: r.id,
      status: r.status,
      noShow: r.status === 'BOOKED' && ended(r) && r.session.status === 'NORMAL',
      createdAt: r.createdAt,
      cancelledAt: r.cancelledAt,
      cancelReason: r.cancelReason,
      payment: r.paymentSource === 'WALLET' ? { source: 'WALLET', name: r.wallet?.ticketType.name ?? '點數' } : { source: 'MEMBERSHIP', name: r.membership?.passPlan.name ?? '月費方案' },
      member: r.member,
      session: { id: r.session.id, startAt: r.session.startAt, minutes: r.session.minutes, status: r.session.status, course: r.session.course.name, courseType: r.session.course.type, coach: r.session.coach.name },
    }));
    return {
      from, to, by, timezone: tz,
      stats: {
        total: list.length,
        active: list.filter((r) => r.status !== 'CANCELLED').length,
        cancelled: list.filter((r) => r.status === 'CANCELLED').length,
        attended: list.filter((r) => r.status === 'REDEEMED').length,
        noShow: list.filter((r) => r.noShow).length,
      },
      rows: list,
    };
  }

  /** 會員清單 (read only): counts, then one page of members with their plan, credits, last booking and whether they're inside. */
  async memberList(tenantId: string, o: { q?: string; filter?: string; page?: number; all?: boolean }) {
    const db = this.prisma.db;
    const term = (o.q ?? '').trim().slice(0, 40);
    const now = new Date();
    const activeMembership = { status: 'ACTIVE' as const, OR: [{ contractEnd: null }, { contractEnd: { gte: now } }] };
    const filters: Record<string, object> = {
      all: {},
      active: { status: 'ACTIVE' },
      suspended: { status: 'SUSPENDED' },
      plan: { memberships: { some: { tenantId, ...activeMembership } } },
      unpaid: { memberships: { some: { tenantId, ...activeMembership, OR: [{ paidThrough: null }, { paidThrough: { lt: new Date(localDate(now, 'Asia/Taipei') + 'T00:00:00Z') } }] } } },
    };
    const f = filters[o.filter ?? 'all'] ? (o.filter ?? 'all') : 'all';
    const search = term ? { OR: [{ name: { contains: term, mode: 'insensitive' as const } }, { phone: { contains: term } }] } : {};
    const where = { tenantId, ...search, ...filters[f] };
    const page = Math.max(1, Math.min(1000, Math.floor(o.page ?? 1)));
    const size = o.all ? 5000 : 30; // all = CSV export (capped)
    const [counts, total, rows] = await Promise.all([
      Promise.all(Object.entries(filters).map(async ([k, w]) => [k, await db.member.count({ where: { tenantId, ...w } })] as const)),
      db.member.count({ where }),
      db.member.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * size,
        take: size,
        select: {
          id: true, name: true, phone: true, email: true, customFields: true, status: true, createdAt: true,
          memberships: { where: { tenantId, ...activeMembership }, orderBy: { contractStart: 'desc' }, take: 1, select: { status: true, paidThrough: true, contractEnd: true, billingMode: true, passPlan: { select: { name: true } } } },
          wallets: { where: { tenantId, balance: { gt: 0 }, expiresAt: { gt: now } }, orderBy: { expiresAt: 'asc' }, select: { balance: true, expiresAt: true, ticketType: { select: { name: true } } } },
          bookings: { where: { tenantId, status: { not: 'CANCELLED' } }, orderBy: { session: { startAt: 'desc' } }, take: 1, select: { session: { select: { startAt: true, course: { select: { name: true } } } } } },
          visits: { where: { tenantId }, orderBy: { enteredAt: 'desc' }, take: 1, select: { enteredAt: true, exitedAt: true } },
        },
      }),
    ]);
    const stayMs = 4 * 3_600_000;
    return {
      counts: Object.fromEntries(counts),
      total,
      page,
      pageSize: size,
      rows: rows.map((m) => {
        const ms = m.memberships[0];
        const v = m.visits[0];
        return {
          id: m.id, name: m.name, phone: m.phone, email: m.email, customFields: m.customFields as Record<string, unknown>, status: m.status, createdAt: m.createdAt,
          membership: ms ? { plan: ms.passPlan.name, paidThrough: ms.paidThrough, contractEnd: ms.contractEnd, billingMode: ms.billingMode } : null,
          wallets: m.wallets.map((w) => ({ name: w.ticketType.name, balance: w.balance, expiresAt: w.expiresAt })),
          lastBooking: m.bookings[0] ? { startAt: m.bookings[0].session.startAt, course: m.bookings[0].session.course.name } : null,
          lastVisit: v ? v.enteredAt : null,
          inside: !!v && !v.exitedAt && now.getTime() - v.enteredAt.getTime() < stayMs,
        };
      }),
    };
  }
}
