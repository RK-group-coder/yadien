import { Injectable } from '@nestjs/common';
import { normalizeBranchName } from '../common/branch';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_SETTINGS, EffectiveSettings, SettingsService } from '../settings/settings.service';
import { addHours, dateOnly, localDate, quotaPeriod } from '../common/time';

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** The member's own profile + payment sources (used by the web page to pick a source). */
  async me(tenantId: string, memberId: string) {
    const db = this.prisma.db;
    const [member, wallets, memberships, bookings] = await Promise.all([
      db.member.findFirst({ where: { id: memberId, tenantId }, select: { id: true, name: true, phone: true, status: true } }),
      db.memberWallet.findMany({
        where: { tenantId, memberId, balance: { gt: 0 }, expiresAt: { gt: new Date() } },
        include: { ticketType: { select: { name: true, categoryId: true } } },
        orderBy: { expiresAt: 'asc' },
      }),
      db.membership.findMany({
        where: { tenantId, memberId, status: 'ACTIVE' },
        include: { passPlan: { select: { name: true, code: true } } },
      }),
      db.booking.findMany({ where: { tenantId, memberId, status: 'BOOKED' }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return { member, wallets, memberships, bookings };
  }

  private async tenantTimezone(tenantId: string, branchId?: string): Promise<string> {
    if (branchId) return (await this.settings.effective(tenantId, branchId)).timezone;
    const t = await this.prisma.db.tenantSettings.findFirst({ where: { tenantId }, select: { timezone: true } });
    return t?.timezone ?? DEFAULT_SETTINGS.timezone;
  }

  /**
   * Home-screen summary: active memberships with this month's quota usage per category
   * (base entitlement + add-ons active today), usable wallets, and the upcoming booking count.
   * The month is the quota period in the branch timezone (same rule the booking path uses).
   */
  async summary(tenantId: string, memberId: string, branchId?: string) {
    const db = this.prisma.db;
    const now = new Date();
    const tz = await this.tenantTimezone(tenantId, branchId);
    const period = quotaPeriod(now, tz);
    const today = localDate(now, tz);

    const [member, memberships, wallets, upcomingBookings] = await Promise.all([
      db.member.findFirst({ where: { id: memberId, tenantId }, select: { id: true, name: true, phone: true, status: true } }),
      db.membership.findMany({
        where: { tenantId, memberId, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        include: {
          passPlan: {
            select: {
              name: true,
              code: true,
              monthlyPrice: true,
              contractMonths: true,
              entitlements: {
                where: { tenantId },
                select: { categoryId: true, perMonth: true, category: { select: { code: true, name: true } } },
              },
            },
          },
          addons: {
            where: { tenantId },
            include: {
              planAddon: {
                select: { name: true, perMonth: true, monthlyPrice: true, categoryId: true, category: { select: { code: true, name: true } } },
              },
            },
          },
          usages: { where: { tenantId, period }, select: { categoryId: true, sourceKey: true, used: true } },
        },
      }),
      db.memberWallet.findMany({
        where: { tenantId, memberId, balance: { gt: 0 }, expiresAt: { gt: now } },
        include: {
          ticketType: { select: { name: true, categoryId: true } },
          ticketPlan: { select: { name: true, credits: true, price: true } },
        },
        orderBy: { expiresAt: 'asc' },
      }),
      db.booking.count({ where: { tenantId, memberId, status: 'BOOKED', session: { startAt: { gt: now } } } }),
    ]);

    return {
      member,
      timezone: tz,
      period,
      memberships: memberships.map((m) => {
        const usedOf = (categoryId: string, sourceKey: string) =>
          m.usages.find((u) => u.categoryId === categoryId && u.sourceKey === sourceKey)?.used ?? 0;
        const quotas = m.passPlan.entitlements.map((e) => {
          const used = usedOf(e.categoryId, 'base');
          return {
            source: 'base',
            label: e.category.name,
            categoryId: e.categoryId,
            category: e.category,
            perMonth: e.perMonth,
            used,
            remaining: e.perMonth === null ? null : Math.max(0, e.perMonth - used),
          };
        });
        for (const a of m.addons) {
          const active = dateOnly(a.startDate) <= today && (!a.endDate || dateOnly(a.endDate) >= today);
          if (!active) continue;
          const used = usedOf(a.planAddon.categoryId, a.id);
          quotas.push({
            source: a.id,
            label: a.planAddon.name,
            categoryId: a.planAddon.categoryId,
            category: a.planAddon.category,
            perMonth: a.planAddon.perMonth,
            used,
            remaining: a.planAddon.perMonth === null ? null : Math.max(0, a.planAddon.perMonth - used),
          });
        }
        return {
          id: m.id,
          planName: m.passPlan.name,
          planCode: m.passPlan.code,
          monthlyPrice: m.agreedMonthlyPrice ?? m.passPlan.monthlyPrice,
          contractMonths: m.passPlan.contractMonths,
          billingMode: m.billingMode,
          contractStart: dateOnly(m.contractStart),
          contractEnd: m.contractEnd ? dateOnly(m.contractEnd) : null,
          paidThrough: m.paidThrough ? dateOnly(m.paidThrough) : null,
          quotas,
        };
      }),
      wallets: wallets.map((w) => ({
        id: w.id,
        name: w.ticketType.name,
        categoryId: w.ticketType.categoryId,
        balance: w.balance,
        expiresAt: w.expiresAt,
        plan: w.ticketPlan,
      })),
      upcomingBookings,
    };
  }

  /**
   * The member's bookings: `upcoming` (BOOKED, not started, soonest first) and `history`
   * (everything else, newest first, last 30). Each row carries its cancel deadline from the
   * branch's effective settings so the UI can tell before calling cancel.
   */
  async bookings(tenantId: string, memberId: string) {
    const db = this.prisma.db;
    const now = new Date();
    const include = {
      session: {
        select: {
          id: true,
          startAt: true,
          minutes: true,
          branchId: true,
          status: true,
          branch: { select: { name: true } },
          course: { select: { name: true, categoryId: true, category: { select: { code: true, name: true } } } },
          coach: { select: { id: true, name: true, type: true } },
          room: { select: { name: true, tier: true } },
        },
      },
    } as const;
    const [upcoming, history] = await Promise.all([
      db.booking.findMany({
        where: { tenantId, memberId, status: 'BOOKED', session: { startAt: { gt: now } } },
        include,
        orderBy: { session: { startAt: 'asc' } },
        take: 100,
      }),
      db.booking.findMany({
        where: { tenantId, memberId, OR: [{ status: { not: 'BOOKED' } }, { session: { startAt: { lte: now } } }] },
        include,
        orderBy: { session: { startAt: 'desc' } },
        take: 30,
      }),
    ]);

    const settingsCache = new Map<string, Promise<EffectiveSettings>>();
    const settingsOf = (branchId: string) => {
      if (!settingsCache.has(branchId)) settingsCache.set(branchId, this.settings.effective(tenantId, branchId));
      return settingsCache.get(branchId)!;
    };
    const shape = async (b: (typeof upcoming)[number]) => {
      const { cancelDeadlineHours } = await settingsOf(b.session.branchId);
      const cancelDeadline = addHours(b.session.startAt, -cancelDeadlineHours);
      const s = b.session;
      return {
        id: b.id,
        status: b.status,
        paymentSource: b.paymentSource,
        createdAt: b.createdAt,
        cancelledAt: b.cancelledAt,
        cancelReason: b.cancelReason,
        cancelDeadline,
        cancellable: b.status === 'BOOKED' && now <= cancelDeadline,
        session: {
          id: s.id,
          startAt: s.startAt,
          minutes: s.minutes,
          status: s.status,
          course: s.course.name,
          categoryId: s.course.categoryId,
          category: s.course.category,
          coach: s.coach,
          room: s.room,
          branch: { id: s.branchId, name: normalizeBranchName(s.branch.name) },
        },
      };
    };
    return {
      upcoming: await Promise.all(upcoming.map(shape)),
      history: await Promise.all(history.map(shape)),
    };
  }
}
