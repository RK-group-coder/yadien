import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, notFound } from '../common/errors';
import { addDays, localDate, zonedInstant } from '../common/time';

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
    return { id: s.id, name: s.name, tenantName: s.tenant.name, role: s.role, branches: s.branches.map((b) => b.branch) };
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
}
