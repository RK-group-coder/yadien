import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, conflict, notFound, unauthorized } from '../common/errors';
import { addDays, addMinutes } from '../common/time';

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

  /** Sessions a member can see: published, not started, not cancelled. */
  async listBookable(tenantId: string, branchId: string) {
    const branch = await this.prisma.db.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true } });
    if (!branch) throw notFound('BRANCH_NOT_FOUND');
    const now = new Date();
    const rows = await this.prisma.db.session.findMany({
      where: { tenantId, branchId, status: 'NORMAL', publishAt: { lte: now }, startAt: { gt: now } },
      orderBy: { startAt: 'asc' },
      take: 200,
      include: {
        course: { select: { name: true, type: true, category: { select: { code: true, name: true } } } },
        coach: { select: { id: true, name: true, type: true } },
        room: { select: { name: true, tier: true } },
      },
    });
    return rows.map((s) => ({
      id: s.id,
      startAt: s.startAt,
      minutes: s.minutes,
      course: s.course.name,
      courseType: s.course.type,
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
