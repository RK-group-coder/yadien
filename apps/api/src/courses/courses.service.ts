import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CourseType, Prisma } from '@prisma/client';
import { PrismaService, Tx, TX_OPTIONS } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, conflict, notFound, UUID_RE } from '../common/errors';
import { type Permission, requirePermission, requireStaffBranch, staffCan } from '../common/permissions';
import { addDays, addMinutes, isYmd, localDate, zonedInstant } from '../common/time';

export interface CourseInput {
  name: string;
  categoryId: string;
  type: CourseType;
  defaultMinutes: number;
  defaultCapacity: number | null;
  defaultMinSize: number;
  description: string | null;
  active: boolean;
}

export interface ScheduleInput {
  branchId: string;
  courseId: string;
  coachId: string;
  roomId: string;
  /** first class, local to the branch */
  date: string;
  time: string;
  minutes?: number;
  capacity?: number;
  minSize?: number;
  /** 1 = a single class; N = the same weekly slot N weeks in a row (one series) */
  repeatWeeks: number;
  /** 0 = Sunday; when present, schedule these weekdays in each calendar week. */
  weekdays?: number[];
  /** later classes: FOLLOW = booking window relative to their own date; SAME_AS_FIRST = open together with the first. Default: 系統設定 */
  repeatRule?: 'FOLLOW' | 'SAME_AS_FIRST';
}

export interface SessionPatch {
  coachId?: string;
  roomId?: string;
  capacity?: number;
  minSize?: number;
  date?: string;
  time?: string;
  minutes?: number;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_REPEAT_WEEKS = 12;
const MAX_SCHEDULE_DAYS = 31;

function int(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw badRequest('INVALID_INPUT', `${field} must be an integer ${min}..${max}`);
  return v;
}
function date(v: unknown, field = 'date'): string {
  if (!isYmd(v)) throw badRequest('INVALID_INPUT', `${field} must be YYYY-MM-DD`);
  return v;
}
function time(v: unknown): string {
  if (typeof v !== 'string' || !TIME_RE.test(v)) throw badRequest('INVALID_INPUT', 'time must be HH:mm');
  return v;
}

/**
 * 課程管理 (staff): the course catalogue (課程項目), the weekly schedule (排課) and session edits.
 * Every write needs the courses.manage permission and, for branch-level data, a staff_branch assignment.
 */
@Injectable()
export class CoursesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  // ---------- 課程項目 ----------

  /** Categories with their courses (inactive included), plus the branch's rooms and coaches for the forms. */
  async catalog(tenantId: string, staffId: string, branchId: string) {
    const db = this.prisma.db;
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const now = new Date();
    const [categories, rooms, coaches, upcoming, canEdit] = await Promise.all([
      db.courseCategory.findMany({
        where: { tenantId },
        orderBy: { code: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          courses: {
            where: { tenantId },
            orderBy: [{ active: 'desc' }, { createdAt: 'asc' }],
            select: {
              id: true, name: true, type: true, defaultMinutes: true, defaultCapacity: true, defaultMinSize: true, description: true, active: true,
              prices: { where: { tenantId }, select: { roomTier: true, price: true } },
            },
          },
        },
      }),
      db.room.findMany({ where: { tenantId, branchId }, orderBy: { name: 'asc' }, select: { id: true, name: true, tier: true, capacity: true } }),
      db.coachBranch.findMany({
        where: { tenantId, branchId, coach: { active: true } },
        select: { coach: { select: { id: true, name: true, type: true, avatarUrl: true, categories: { where: { tenantId }, select: { categoryId: true } } } } },
      }),
      db.session.groupBy({ by: ['courseId'], where: { tenantId, branchId, status: 'NORMAL', startAt: { gt: now } }, _count: { _all: true } }),
      staffCan(db, tenantId, staffId, 'courses.manage'),
    ]);
    const upcomingBy = new Map(upcoming.map((u) => [u.courseId, u._count._all]));
    return {
      canEdit,
      categories: categories.map((c) => ({
        ...c,
        courses: c.courses.map(({ prices, ...k }) => ({ ...k, prices, upcomingSessions: upcomingBy.get(k.id) ?? 0 })),
      })),
      rooms,
      coaches: coaches
        .map(({ coach: { categories: cats, ...c } }) => ({ ...c, categoryIds: cats.map((x) => x.categoryId) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')),
    };
  }

  static parseCourseInput(body: any, partial: true): Partial<CourseInput>;
  static parseCourseInput(body: any, partial?: false): CourseInput;
  static parseCourseInput(body: any, partial = false): Partial<CourseInput> {
    const b = body ?? {};
    const out: Partial<CourseInput> = {};
    const has = (k: string) => b[k] !== undefined;
    if (!partial || has('name')) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 40) throw badRequest('INVALID_INPUT', 'name must be 1..40 characters');
      out.name = b.name.trim();
    }
    if (!partial || has('categoryId')) out.categoryId = b.categoryId;
    if (!partial || has('type')) {
      if (b.type !== 'GROUP' && b.type !== 'PRIVATE') throw badRequest('INVALID_INPUT', 'type must be GROUP or PRIVATE');
      out.type = b.type;
    }
    if (!partial || has('defaultMinutes')) out.defaultMinutes = int(b.defaultMinutes, 'defaultMinutes', 5, 600);
    if (!partial || has('defaultCapacity')) out.defaultCapacity = b.defaultCapacity === null ? null : int(b.defaultCapacity, 'defaultCapacity', 1, 500);
    if (!partial || has('defaultMinSize')) out.defaultMinSize = int(b.defaultMinSize ?? 1, 'defaultMinSize', 1, 500);
    if (!partial || has('description')) {
      const d = b.description == null ? '' : b.description;
      if (typeof d !== 'string' || d.length > 500) throw badRequest('INVALID_INPUT', 'description must be at most 500 characters');
      out.description = d.trim() || null;
    }
    if (!partial || has('active')) {
      if (typeof (b.active ?? true) !== 'boolean') throw badRequest('INVALID_INPUT', 'active must be boolean');
      out.active = b.active ?? true;
    }
    return out;
  }

  private assertMinSize(minSize: number, capacity: number | null) {
    if (capacity !== null && minSize > capacity) throw badRequest('MIN_SIZE_OVER_CAPACITY', 'minSize cannot exceed capacity');
  }

  async createCourse(tenantId: string, staffId: string, input: CourseInput) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    const cat = await db.courseCategory.findFirst({ where: { id: input.categoryId, tenantId }, select: { id: true } });
    if (!cat) throw notFound('CATEGORY_NOT_FOUND');
    this.assertMinSize(input.defaultMinSize, input.defaultCapacity);
    return db.course.create({ data: { tenantId, ...input } });
  }

  async updateCourse(tenantId: string, staffId: string, courseId: string, patch: Partial<CourseInput>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    const cur = await db.course.findFirst({ where: { id: courseId, tenantId } });
    if (!cur) throw notFound('COURSE_NOT_FOUND');
    if (patch.categoryId && patch.categoryId !== cur.categoryId) {
      const cat = await db.courseCategory.findFirst({ where: { id: patch.categoryId, tenantId }, select: { id: true } });
      if (!cat) throw notFound('CATEGORY_NOT_FOUND');
    }
    this.assertMinSize(patch.defaultMinSize ?? cur.defaultMinSize, patch.defaultCapacity !== undefined ? patch.defaultCapacity : cur.defaultCapacity);
    // Scheduled sessions keep their own minutes / capacity / min size: editing the course only changes defaults for new ones.
    return db.course.update({ where: { id: cur.id, tenantId }, data: patch });
  }

  async createCategory(tenantId: string, staffId: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 20) throw badRequest('INVALID_INPUT', 'name must be 1..20 characters');
    if (await db.courseCategory.findFirst({ where: { tenantId, name }, select: { id: true } })) throw conflict('CATEGORY_NAME_TAKEN');
    // code is the stable machine key (unique per tenant); staff only ever see the name
    return db.courseCategory.create({ data: { tenantId, name, code: `CAT_${randomUUID().slice(0, 8).toUpperCase()}` }, select: { id: true, code: true, name: true } });
  }

  // ---------- 教練 ----------

  /** Coaches assigned to the branch (inactive included) with what they teach and how busy they are. */
  async coaches(tenantId: string, staffId: string, branchId: string) {
    const db = this.prisma.db;
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const now = new Date();
    const [rows, categories, upcoming, week, canEdit] = await Promise.all([
      db.coachBranch.findMany({
        where: { tenantId, branchId },
        select: { coach: { select: { id: true, name: true, type: true, active: true, avatarUrl: true, photoUrl: true, staffId: true, categories: { where: { tenantId }, select: { categoryId: true } } } } },
      }),
      db.courseCategory.findMany({ where: { tenantId }, orderBy: { code: 'asc' }, select: { id: true, name: true } }),
      db.session.groupBy({ by: ['coachId'], where: { tenantId, branchId, status: 'NORMAL', startAt: { gt: now } }, _count: { _all: true } }),
      db.session.groupBy({ by: ['coachId'], where: { tenantId, branchId, status: 'NORMAL', startAt: { gt: now, lt: addDays(now, 7) } }, _count: { _all: true } }),
      staffCan(db, tenantId, staffId, 'courses.manage'),
    ]);
    const up = new Map(upcoming.map((u) => [u.coachId, u._count._all]));
    const wk = new Map(week.map((u) => [u.coachId, u._count._all]));
    return {
      canEdit,
      categories,
      coaches: rows
        .map(({ coach: { categories: cats, staffId: linked, ...c } }) => ({
          ...c,
          hasStaffAccount: !!linked,
          categoryIds: cats.map((x) => x.categoryId),
          upcomingSessions: up.get(c.id) ?? 0,
          next7Days: wk.get(c.id) ?? 0,
        }))
        .sort((a, b) => Number(b.active) - Number(a.active) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'zh-Hant')),
    };
  }

  static parseCoachInput(body: any, partial = false): { name?: string; type?: 'STAFF' | 'FREELANCE'; categoryIds?: string[]; active?: boolean } {
    const b = body ?? {};
    const out: { name?: string; type?: 'STAFF' | 'FREELANCE'; categoryIds?: string[]; active?: boolean } = {};
    if (!partial || b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 30) throw badRequest('INVALID_INPUT', 'name must be 1..30 characters');
      out.name = b.name.trim();
    }
    if (!partial || b.type !== undefined) {
      if (b.type !== 'STAFF' && b.type !== 'FREELANCE') throw badRequest('INVALID_INPUT', 'type must be STAFF (館內常駐) or FREELANCE (自由教練)');
      out.type = b.type;
    }
    if (!partial || b.categoryIds !== undefined) {
      const ids = b.categoryIds ?? [];
      if (!Array.isArray(ids) || ids.length > 50 || !ids.every((x: unknown) => typeof x === 'string' && UUID_RE.test(x))) throw badRequest('INVALID_INPUT', 'categoryIds must be UUIDs');
      out.categoryIds = [...new Set(ids as string[])];
    }
    if (b.active !== undefined) {
      if (typeof b.active !== 'boolean') throw badRequest('INVALID_INPUT', 'active must be boolean');
      out.active = b.active;
    }
    return out;
  }

  private async assertCategories(tenantId: string, ids: string[]) {
    if (!ids.length) return;
    const n = await this.prisma.db.courseCategory.count({ where: { tenantId, id: { in: ids } } });
    if (n !== ids.length) throw notFound('CATEGORY_NOT_FOUND');
  }

  /** New coach working at the branch. */
  async createCoach(tenantId: string, staffId: string, branchId: string, input: ReturnType<typeof CoursesService.parseCoachInput>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    await requireStaffBranch(db, tenantId, staffId, branchId);
    await this.assertCategories(tenantId, input.categoryIds ?? []);
    return db.$transaction(async (tx) => {
      const coach = await tx.coach.create({ data: { tenantId, name: input.name!, type: input.type!, active: input.active ?? true } });
      await tx.coachBranch.create({ data: { tenantId, coachId: coach.id, branchId } });
      if (input.categoryIds?.length) await tx.coachCourseCategory.createMany({ data: input.categoryIds.map((categoryId) => ({ tenantId, coachId: coach.id, categoryId })) });
      return coach;
    });
  }

  /** Edit a coach of one of the caller's branches. Classes already scheduled are not touched. */
  async updateCoach(tenantId: string, staffId: string, coachId: string, input: ReturnType<typeof CoursesService.parseCoachInput>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    const mine = await db.coachBranch.findFirst({ where: { tenantId, coachId, branch: { staffBranches: { some: { staffId } } } }, select: { coachId: true } });
    if (!mine) throw notFound('COACH_NOT_FOUND');
    if (input.categoryIds) await this.assertCategories(tenantId, input.categoryIds);
    return db.$transaction(async (tx) => {
      const { categoryIds, ...fields } = input;
      const coach = Object.keys(fields).length
        ? await tx.coach.update({ where: { id: coachId, tenantId }, data: fields })
        : await tx.coach.findFirstOrThrow({ where: { id: coachId, tenantId } });
      if (categoryIds) {
        await tx.coachCourseCategory.deleteMany({ where: { tenantId, coachId } });
        if (categoryIds.length) await tx.coachCourseCategory.createMany({ data: categoryIds.map((categoryId) => ({ tenantId, coachId, categoryId })) });
      }
      return coach;
    });
  }

  // ---------- 排課 ----------

  /** Sessions starting in [from, from + days) local days at a branch, any status, without rosters. */
  async schedule(tenantId: string, staffId: string, branchId: string, from: string | undefined, days: number) {
    const db = this.prisma.db;
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const tz = (await this.settings.effective(tenantId, branchId)).timezone;
    const start = from === undefined ? localDate(new Date(), tz) : date(from, 'from');
    int(days, 'days', 1, MAX_SCHEDULE_DAYS);
    const lo = zonedInstant(start, '00:00', tz);
    const rows = await db.session.findMany({
      where: { tenantId, branchId, startAt: { gte: lo, lt: addDays(lo, days) } },
      orderBy: { startAt: 'asc' },
      select: {
        id: true, startAt: true, minutes: true, status: true, capacity: true, bookedCount: true, minSize: true, seriesId: true, publishAt: true, bookingOpenAt: true,
        course: { select: { id: true, name: true, type: true, categoryId: true } },
        coach: { select: { id: true, name: true, avatarUrl: true, type: true } },
        originalCoach: { select: { id: true, name: true } },
        room: { select: { id: true, name: true, tier: true } },
      },
    });
    const rentals = await db.roomRental.findMany({
      where: { tenantId, branchId, cancelledAt: null, startAt: { lt: addDays(lo, days) }, endAt: { gt: lo } },
      orderBy: { startAt: 'asc' },
      select: { id: true, startAt: true, endAt: true, renterName: true, renterPhone: true, fee: true, note: true, room: { select: { id: true, name: true } } },
    });
    return { from: start, days, timezone: tz, sessions: rows, rentals };
  }

  static parseScheduleInput(body: any): ScheduleInput {
    const b = body ?? {};
    return {
      branchId: b.branchId,
      courseId: b.courseId,
      coachId: b.coachId,
      roomId: b.roomId,
      date: date(b.date),
      time: time(b.time),
      minutes: b.minutes === undefined ? undefined : int(b.minutes, 'minutes', 5, 600),
      capacity: b.capacity === undefined ? undefined : int(b.capacity, 'capacity', 1, 500),
      minSize: b.minSize === undefined ? undefined : int(b.minSize, 'minSize', 1, 500),
      repeatWeeks: int(b.repeatWeeks ?? 1, 'repeatWeeks', 1, MAX_REPEAT_WEEKS),
      weekdays: b.weekdays === undefined ? undefined : (() => {
        if (!Array.isArray(b.weekdays) || b.weekdays.length === 0 || b.weekdays.length > 7) throw badRequest('INVALID_INPUT', 'weekdays must contain 1..7 distinct days');
        const weekdays = b.weekdays.map((weekday: unknown) => int(weekday, 'weekday', 0, 6));
        if (new Set(weekdays).size !== weekdays.length) throw badRequest('INVALID_INPUT', 'weekdays must be distinct');
        return weekdays;
      })(),
      repeatRule: b.repeatRule === undefined ? undefined : (() => {
        if (b.repeatRule !== 'FOLLOW' && b.repeatRule !== 'SAME_AS_FIRST') throw badRequest('INVALID_INPUT', 'repeatRule must be FOLLOW or SAME_AS_FIRST');
        return b.repeatRule as 'FOLLOW' | 'SAME_AS_FIRST';
      })(),
    };
  }

  /** Serialises schedule writes of one tenant so two staff can't double-book a coach or room in the same instant. */
  private lockSchedule(tx: Tx, tenantId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'schedule:' + tenantId}))`;
  }

  private async clash(tx: Tx, tenantId: string, coachId: string, roomId: string, startAt: Date, minutes: number, exceptId?: string) {
    const endAt = addMinutes(startAt, minutes);
    const rows = await tx.$queryRaw<{ coach: boolean }[]>`
      SELECT (coach_id = ${coachId}::uuid) AS coach FROM "session"
      WHERE tenant_id = ${tenantId}::uuid AND status = 'NORMAL'
        AND (coach_id = ${coachId}::uuid OR room_id = ${roomId}::uuid)
        AND id <> COALESCE(${exceptId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND start_at < ${endAt} AND start_at + make_interval(mins => minutes) > ${startAt}
      LIMIT 1`;
    if (rows.length) return rows[0].coach ? 'COACH_BUSY' : 'ROOM_BUSY';
    return this.rentalClash(tx, tenantId, roomId, startAt, endAt);
  }

  private async rentalClash(tx: Tx, tenantId: string, roomId: string, startAt: Date, endAt: Date, exceptId?: string) {
    const rented = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM room_rental
      WHERE tenant_id = ${tenantId}::uuid AND room_id = ${roomId}::uuid AND cancelled_at IS NULL
        AND id <> COALESCE(${exceptId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND start_at < ${endAt} AND end_at > ${startAt}
      LIMIT 1`;
    return rented.length ? 'ROOM_RENTED' : null;
  }

  // ---------- 場租 ----------

  static parseRental(body: any) {
    const b = body ?? {};
    for (const f of ['branchId', 'roomId'] as const) if (typeof b[f] !== 'string' || !UUID_RE.test(b[f])) throw badRequest('INVALID_INPUT', `${f} must be a UUID`);
    const d = date(b.date);
    const start = time(b.start);
    const end = time(b.end);
    if (end <= start) throw badRequest('INVALID_INPUT', 'end must be after start');
    if (typeof b.renterName !== 'string' || !b.renterName.trim() || b.renterName.trim().length > 40) throw badRequest('INVALID_INPUT', 'renterName must be 1..40 characters');
    const fee = b.fee == null || b.fee === '' ? null : Number(b.fee);
    if (fee !== null && (!Number.isFinite(fee) || fee < 0 || fee > 1_000_000)) throw badRequest('INVALID_INPUT', 'fee must be 0..1,000,000');
    return {
      branchId: b.branchId as string, roomId: b.roomId as string, date: d, start, end,
      renterName: (b.renterName as string).trim(),
      renterPhone: b.renterPhone ? String(b.renterPhone).trim().slice(0, 20) : null,
      fee, note: b.note ? String(b.note).trim().slice(0, 200) : null,
    };
  }

  /** 場租: block a room for a renter. Refused while a class or another rental holds the room. */
  async createRental(tenantId: string, staffId: string, r: ReturnType<typeof CoursesService.parseRental>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    await requireStaffBranch(db, tenantId, staffId, r.branchId);
    const room = await db.room.findFirst({ where: { id: r.roomId, tenantId, branchId: r.branchId }, select: { id: true } });
    if (!room) throw notFound('ROOM_NOT_FOUND');
    const tz = (await this.settings.effective(tenantId, r.branchId)).timezone;
    const startAt = zonedInstant(r.date, r.start, tz);
    const endAt = zonedInstant(r.date, r.end, tz);
    if (startAt <= new Date()) throw badRequest('IN_PAST', 'start is in the past');
    return db.$transaction(async (tx) => {
      await this.lockSchedule(tx, tenantId);
      const busy = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "session" WHERE tenant_id = ${tenantId}::uuid AND room_id = ${r.roomId}::uuid AND status = 'NORMAL'
          AND start_at < ${endAt} AND start_at + make_interval(mins => minutes) > ${startAt} LIMIT 1`;
      if (busy.length) throw conflict('ROOM_BUSY');
      const rented = await this.rentalClash(tx, tenantId, r.roomId, startAt, endAt);
      if (rented) throw conflict(rented);
      return tx.roomRental.create({
        data: { tenantId, branchId: r.branchId, roomId: r.roomId, startAt, endAt, renterName: r.renterName, renterPhone: r.renterPhone, fee: r.fee, note: r.note, staffId },
      });
    }, TX_OPTIONS);
  }

  async cancelRental(tenantId: string, staffId: string, id: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    const r = await db.roomRental.findFirst({ where: { id, tenantId }, select: { branchId: true } });
    if (!r) throw notFound('RENTAL_NOT_FOUND');
    await requireStaffBranch(db, tenantId, staffId, r.branchId);
    const done = await db.roomRental.updateMany({ where: { id, tenantId, cancelledAt: null }, data: { cancelledAt: new Date() } });
    if (done.count === 0) throw conflict('RENTAL_ALREADY_CANCELLED');
    return { id, cancelled: true };
  }

  private async resources(tenantId: string, branchId: string, coachId: string, roomId: string, categoryId: string) {
    const db = this.prisma.db;
    const [atBranch, qualified, room] = await Promise.all([
      db.coachBranch.findFirst({ where: { tenantId, branchId, coachId, coach: { active: true } }, select: { coachId: true } }),
      db.coachCourseCategory.findFirst({ where: { tenantId, coachId, categoryId }, select: { coachId: true } }),
      db.room.findFirst({ where: { id: roomId, tenantId, branchId } }),
    ]);
    if (!atBranch) throw notFound('COACH_NOT_AT_BRANCH');
    if (!qualified) throw badRequest('COACH_NOT_QUALIFIED', 'Coach is not qualified for this course category');
    if (!room) throw notFound('ROOM_NOT_FOUND');
    return room;
  }

  /**
   * Schedule one class or selected weekdays over N weeks (one series). Slots in the past or already
   * taken by the coach / room are skipped and reported; the rest are created together.
   */
  async createSessions(tenantId: string, staffId: string, input: ScheduleInput, opts: { requirePermission?: Permission; openNow?: boolean } = {}) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, opts.requirePermission ?? 'courses.manage');
    await requireStaffBranch(db, tenantId, staffId, input.branchId);
    const course = await db.course.findFirst({ where: { id: input.courseId, tenantId } });
    if (!course) throw notFound('COURSE_NOT_FOUND');
    if (!course.active) throw conflict('COURSE_INACTIVE');
    const room = await this.resources(tenantId, input.branchId, input.coachId, input.roomId, course.categoryId);
    const minutes = input.minutes ?? course.defaultMinutes;
    if (minutes % 5 !== 0) throw badRequest('INVALID_INPUT', 'minutes must be in 5-minute steps');
    const capacity = input.capacity ?? Math.min(course.defaultCapacity ?? room.capacity, room.capacity);
    if (capacity > room.capacity) throw badRequest('CAPACITY_EXCEEDS_ROOM', `room holds ${room.capacity}`);
    const minSize = input.minSize ?? Math.min(course.defaultMinSize, capacity);
    this.assertMinSize(minSize, capacity);
    const s = await this.settings.effective(tenantId, input.branchId);
    const rule = input.repeatRule ?? (await this.settings.prefs(tenantId)).repeatRule;
    const now = new Date();
    const firstWeekday = new Date(`${input.date}T00:00:00Z`).getUTCDay();
    const plannedDates = Array.from({ length: input.repeatWeeks }, (_, weekIndex) =>
      input.weekdays
        ? input.weekdays.map((weekday) => 7 * weekIndex + (weekday - firstWeekday + 7) % 7).sort((a, b) => a - b)
        : [7 * weekIndex],
    ).flat().map((offset) => new Date(Date.parse(`${input.date}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10));
    const seriesId = plannedDates.length > 1 ? randomUUID() : null;

    return db.$transaction(async (tx) => {
      await this.lockSchedule(tx, tenantId);
      const created: Prisma.SessionCreateManyInput[] = [];
      const skipped: { startAt: Date; reason: string }[] = [];
      for (const plannedDate of plannedDates) {
        const startAt = zonedInstant(plannedDate, input.time, s.timezone);
        if (startAt <= now) {
          skipped.push({ startAt, reason: 'IN_PAST' });
          continue;
        }
        const busy = await this.clash(tx, tenantId, input.coachId, room.id, startAt, minutes);
        if (busy) {
          skipped.push({ startAt, reason: busy });
          continue;
        }
        created.push({
          id: randomUUID(), tenantId, branchId: input.branchId, courseId: course.id, coachId: input.coachId, roomId: room.id,
          startAt, minutes, capacity, minSize, seriesId,
          // 約私課 opens the slot for booking immediately; normal classes follow the booking window
          publishAt: opts.openNow ? now : addDays(startAt, -s.publishDays),
          bookingOpenAt: opts.openNow ? now : addDays(startAt, -s.bookingOpenDays),
        });
      }
      if (created.length === 0) throw conflict(skipped[0]?.reason ?? 'SLOT_CONFLICT', 'No week could be scheduled');
      // 與第一堂完全相同: every class of the series is published / opened when the first one is
      if (rule === 'SAME_AS_FIRST' && !opts.openNow) {
        for (const c of created.slice(1)) {
          c.publishAt = created[0].publishAt;
          c.bookingOpenAt = created[0].bookingOpenAt;
        }
      }
      await tx.session.createMany({ data: created });
      return { seriesId, created: created.map((c) => ({ id: c.id, startAt: c.startAt })), skipped };
    }, TX_OPTIONS);
  }

  static parseSessionPatch(body: any): SessionPatch {
    const b = body ?? {};
    const p: SessionPatch = {};
    if (b.coachId !== undefined) p.coachId = b.coachId;
    if (b.roomId !== undefined) p.roomId = b.roomId;
    if (b.capacity !== undefined) p.capacity = int(b.capacity, 'capacity', 1, 500);
    if (b.minSize !== undefined) p.minSize = int(b.minSize, 'minSize', 1, 500);
    if (b.minutes !== undefined) {
      p.minutes = int(b.minutes, 'minutes', 5, 600);
      if (p.minutes % 5 !== 0) throw badRequest('INVALID_INPUT', 'minutes must be in 5-minute steps');
    }
    if (b.date !== undefined || b.time !== undefined) {
      p.date = date(b.date);
      p.time = time(b.time);
    }
    if (Object.keys(p).length === 0) throw badRequest('INVALID_INPUT', 'nothing to change');
    return p;
  }

  /**
   * Edit a class that hasn't started. Coach, room, capacity and min size can change any time (capacity
   * never below the seats already booked); the time and length only while nobody has booked, since
   * members booked that slot.
   */
  async updateSession(tenantId: string, staffId: string, sessionId: string, p: SessionPatch) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'courses.manage');
    const cur = await db.session.findFirst({ where: { id: sessionId, tenantId }, include: { course: true } });
    if (!cur) throw notFound('SESSION_NOT_FOUND');
    await requireStaffBranch(db, tenantId, staffId, cur.branchId);
    if (cur.status !== 'NORMAL') throw conflict('SESSION_CANCELLED');
    if (cur.startAt <= new Date()) throw conflict('SESSION_STARTED');

    const coachId = p.coachId ?? cur.coachId;
    const roomId = p.roomId ?? cur.roomId;
    const room = await this.resources(tenantId, cur.branchId, coachId, roomId, cur.course.categoryId);
    const s = await this.settings.effective(tenantId, cur.branchId);
    const startAt = p.date ? zonedInstant(p.date, p.time!, s.timezone) : cur.startAt;
    const minutes = p.minutes ?? cur.minutes;
    const timeChanged = startAt.getTime() !== cur.startAt.getTime() || minutes !== cur.minutes;
    if (timeChanged && startAt <= new Date()) throw badRequest('IN_PAST', 'new start time is in the past');
    const capacity = p.capacity ?? Math.min(cur.capacity, room.capacity);
    if (capacity > room.capacity) throw badRequest('CAPACITY_EXCEEDS_ROOM', `room holds ${room.capacity}`);
    const minSize = p.minSize ?? Math.min(cur.minSize, capacity);
    this.assertMinSize(minSize, capacity);

    return db.$transaction(async (tx) => {
      await this.lockSchedule(tx, tenantId);
      if (timeChanged || coachId !== cur.coachId || roomId !== cur.roomId) {
        const busy = await this.clash(tx, tenantId, coachId, roomId, startAt, minutes, cur.id);
        if (busy) throw conflict(busy);
      }
      // Re-checked in the UPDATE itself: a booking may land between the read above and this write.
      const done = await tx.session.updateMany({
        where: { id: cur.id, tenantId, status: 'NORMAL', bookedCount: timeChanged ? 0 : { lte: capacity } },
        data: {
          coachId, roomId, capacity, minSize, startAt, minutes,
          // 代課: remember who was scheduled; handing it back to them clears the mark
          ...(coachId !== cur.coachId ? { originalCoachId: coachId === (cur.originalCoachId ?? cur.coachId) ? null : (cur.originalCoachId ?? cur.coachId) } : {}),
          ...(timeChanged ? { publishAt: addDays(startAt, -s.publishDays), bookingOpenAt: addDays(startAt, -s.bookingOpenDays) } : {}),
        },
      });
      if (done.count === 0) {
        const now = await tx.session.findFirst({ where: { id: cur.id, tenantId }, select: { status: true } });
        if (now?.status !== 'NORMAL') throw conflict('SESSION_CANCELLED');
        throw conflict(timeChanged ? 'SESSION_HAS_BOOKINGS' : 'CAPACITY_BELOW_BOOKED');
      }
      return tx.session.findFirst({ where: { id: cur.id, tenantId } });
    }, TX_OPTIONS);
  }
}
