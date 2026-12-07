import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, conflict, notFound, unauthorized } from '../common/errors';
import { addDays, addMinutes, localDate } from '../common/time';
import { bookingClosesAt } from '../common/prefs';

export interface CreateSessionInput {
  branchId: string;
  courseId: string;
  coachId: string;
  roomId: string;
  startAt: string;
  minutes?: number;
  capacity?: number;
  minSize?: number;
  seriesId?: string;
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Sessions a member can see: published, not started, not cancelled.
   * With `date` (YYYY-MM-DD), only sessions starting on that calendar day in the branch timezone.
   */
  async listBookable(tenantId: string, branchId: string, date?: string) {
    const branch = await this.prisma.db.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true } });
    if (!branch) throw notFound('BRANCH_NOT_FOUND');
    const now = new Date();
    let range: { gte: Date; lt: Date } | undefined;
    let tz: string | undefined;
    if (date !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
        throw badRequest('INVALID_INPUT', 'date must be YYYY-MM-DD');
      }
      tz = (await this.settings.effective(tenantId, branchId)).timezone;
      // Any timezone offset is within ±14h: fetch a padded UTC window, then filter by local date.
      const midnightUtc = Date.parse(`${date}T00:00:00Z`);
      range = { gte: new Date(midnightUtc - 14 * 3_600_000), lt: new Date(midnightUtc + 38 * 3_600_000) };
    }
    const found = await this.prisma.db.session.findMany({
      where: {
        tenantId,
        branchId,
        status: 'NORMAL',
        publishAt: { lte: now },
        // padded by the longest class so END-mode cutoffs still see classes in progress; filtered below
        startAt: range ? { gt: addMinutes(now, -600), gte: range.gte, lt: range.lt } : { gt: addMinutes(now, -600) },
      },
      orderBy: { startAt: 'asc' },
      take: 200,
      include: {
        course: { select: { name: true, type: true, categoryId: true, category: { select: { code: true, name: true } } } },
        coach: { select: { id: true, name: true, type: true } },
        room: { select: { name: true, tier: true } },
      },
    });
    const prefs = await this.settings.prefs(tenantId);
    const open = found.filter((s) => bookingClosesAt(prefs, s.startAt, s.minutes) > now);
    const rows = tz ? open.filter((s) => localDate(s.startAt, tz!) === date) : open;
    return rows.map((s) => ({
      id: s.id,
      startAt: s.startAt,
      minutes: s.minutes,
      courseId: s.courseId,
      course: s.course.name,
      courseType: s.course.type,
      categoryId: s.course.categoryId,
      category: s.course.category,
      coach: s.coach,
      room: s.room,
      capacity: s.capacity,
      bookedCount: s.bookedCount,
      seatsLeft: s.capacity - s.bookedCount,
      bookingOpenAt: s.bookingOpenAt,
      bookingOpen: s.bookingOpenAt <= now,
    }));
  }

  async assertStaffBranch(tenantId: string, staffId: string, branchId: string) {
    const ok = await this.prisma.db.staffBranch.findFirst({ where: { tenantId, staffId, branchId } });
    if (!ok) throw unauthorized('STAFF_NOT_ASSIGNED_TO_BRANCH');
  }

  /** Schedule a session; publish/booking-open instants come from effective settings. */
  async create(tenantId: string, staffId: string, input: CreateSessionInput) {
    const startAt = new Date(input.startAt);
    if (Number.isNaN(startAt.getTime())) throw badRequest('INVALID_INPUT', 'startAt must be ISO-8601');
    await this.assertStaffBranch(tenantId, staffId, input.branchId);
    const db = this.prisma.db;
    const [course, coach, room] = await Promise.all([
      db.course.findFirst({ where: { id: input.courseId, tenantId } }),
      db.coachBranch.findFirst({ where: { coachId: input.coachId, branchId: input.branchId, tenantId } }),
      db.room.findFirst({ where: { id: input.roomId, branchId: input.branchId, tenantId } }),
    ]);
    if (!course) throw notFound('COURSE_NOT_FOUND');
    if (!coach) throw notFound('COACH_NOT_AT_BRANCH');
    if (!room) throw notFound('ROOM_NOT_FOUND');

    const minutes = input.minutes ?? course.defaultMinutes;
    const capacity = Math.min(input.capacity ?? course.defaultCapacity ?? room.capacity, room.capacity);
    const endAt = addMinutes(startAt, minutes);
    const clash = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "session"
      WHERE tenant_id = ${tenantId}::uuid AND status = 'NORMAL'
        AND (coach_id = ${input.coachId}::uuid OR room_id = ${input.roomId}::uuid)
        AND start_at < ${endAt} AND start_at + make_interval(mins => minutes) > ${startAt}
      LIMIT 1`;
    if (clash.length) throw conflict('SLOT_CONFLICT', 'Coach or room already has a session in this slot');

    const s = await this.settings.effective(tenantId, input.branchId);
    return db.session.create({
      data: {
        tenantId,
        branchId: input.branchId,
        courseId: course.id,
        coachId: input.coachId,
        roomId: room.id,
        startAt,
        minutes,
        capacity,
        minSize: input.minSize ?? 1,
        seriesId: input.seriesId ?? null,
        publishAt: addDays(startAt, -s.publishDays),
        bookingOpenAt: addDays(startAt, -s.bookingOpenDays),
      },
    });
  }
}
