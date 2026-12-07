import { Injectable } from '@nestjs/common';
import { Prisma, VisitSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, conflict, notFound } from '../common/errors';
import { requirePermission, requireStaffBranch } from '../common/permissions';
import { addDays, addHours, isYmd, localDate, zonedInstant } from '../common/time';

/** A visit nobody checked out of counts as having left this long after entry. */
export const MAX_STAY_HOURS = 4;
const SAMPLE_MIN = 15;
const MAX_STAY_MS = MAX_STAY_HOURS * 3_600_000;

interface Row { memberId: string; enteredAt: Date; exitedAt: Date | null; source: VisitSource }

const hourFmt = new Map<string, Intl.DateTimeFormat>();
function localHour(at: Date, tz: string): number {
  let f = hourFmt.get(tz);
  if (!f) hourFmt.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' })));
  return Number(f.format(at)) % 24;
}
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** When a visit ends for counting: its exit, else entry + max stay; never later than `now`. */
const endOf = (v: Row, now: Date) => Math.min(v.exitedAt?.getTime() ?? v.enteredAt.getTime() + MAX_STAY_MS, now.getTime());
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

/** 15-minute occupancy samples over [lo, hi) — only up to `now` — and the peak. */
function occupancy(rows: Row[], lo: Date, hi: Date, now: Date) {
  const samples: { at: Date; inside: number }[] = [];
  let peak = { inside: 0, at: null as Date | null };
  const until = Math.min(hi.getTime(), now.getTime() + 1);
  for (let t = lo.getTime(); t < until; t += SAMPLE_MIN * 60_000) {
    let n = 0;
    for (const v of rows) if (v.enteredAt.getTime() <= t && endOf(v, now) > t) n++;
    samples.push({ at: new Date(t), inside: n });
    if (n > peak.inside) peak = { inside: n, at: new Date(t) };
  }
  return { samples, peak };
}

function avgStayMinutes(rows: Row[], now: Date) {
  const closed = rows.filter((v) => v.exitedAt || v.enteredAt.getTime() + MAX_STAY_MS <= now.getTime());
  if (!closed.length) return null;
  return Math.round(closed.reduce((n, v) => n + (endOf(v, now) - v.enteredAt.getTime()), 0) / closed.length / 60_000);
}

/**
 * 入館紀錄 & 流量統計. A visit opens when the counter checks a member in, or automatically when a
 * class booking is redeemed (報到); it closes on check-out or after MAX_STAY_HOURS.
 * Statistics are aggregated in memory from one branch's visits for the period, in the branch timezone.
 */
@Injectable()
export class VisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Counter lookup by name or phone, with where each member currently is. */
  async searchMembers(tenantId: string, staffId: string, q: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'visits.manage');
    const term = q.trim();
    if (term.length < 1 || term.length > 40) throw badRequest('INVALID_INPUT', 'q must be 1..40 characters');
    const members = await db.member.findMany({
      where: { tenantId, OR: [{ name: { contains: term, mode: 'insensitive' } }, { phone: { contains: term } }] },
      orderBy: { name: 'asc' },
      take: 12,
      select: {
        id: true, name: true, phone: true, status: true,
        visits: { where: { tenantId, exitedAt: null, enteredAt: { gt: new Date(Date.now() - MAX_STAY_MS) } }, select: { id: true, branchId: true, enteredAt: true } },
      },
    });
    return members.map(({ visits, ...m }) => ({ ...m, openVisit: visits[0] ?? null }));
  }

  /** Who is inside right now. */
  async inside(tenantId: string, staffId: string, branchId: string) {
    const db = this.prisma.db;
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const rows = await db.visit.findMany({
      where: { tenantId, branchId, exitedAt: null, enteredAt: { gt: new Date(Date.now() - MAX_STAY_MS) } },
      orderBy: { enteredAt: 'desc' },
      select: { id: true, enteredAt: true, source: true, member: { select: { id: true, name: true, phone: true } } },
    });
    return { count: rows.length, maxStayHours: MAX_STAY_HOURS, visits: rows };
  }

  async checkInAtCounter(tenantId: string, staffId: string, branchId: string, memberId: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'visits.manage');
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const m = await db.member.findFirst({ where: { id: memberId, tenantId }, select: { status: true } });
    if (!m) throw notFound('MEMBER_NOT_FOUND');
    if (m.status !== 'ACTIVE') throw conflict('MEMBER_INACTIVE');
    const r = await this.open(tenantId, branchId, memberId, 'COUNTER', staffId);
    if (!r.created) throw conflict('ALREADY_INSIDE');
    return r.visit;
  }

  /** 報到核銷 implies the member is here: open a visit unless one is already open at this branch. Best effort. */
  async recordClassEntry(tenantId: string, branchId: string, memberId: string, staffId: string) {
    try {
      await this.open(tenantId, branchId, memberId, 'CLASS', staffId);
    } catch {
      /* attendance stats must never block a redemption */
    }
  }

  private async open(tenantId: string, branchId: string, memberId: string, source: VisitSource, staffId: string | null) {
    const db = this.prisma.db;
    const now = new Date();
    // Forgotten check-outs: close them at entry + max stay so they stop counting and free the open slot.
    await db.$executeRaw`
      UPDATE visit SET exited_at = entered_at + make_interval(hours => ${MAX_STAY_HOURS}::int)
      WHERE tenant_id = ${tenantId}::uuid AND member_id = ${memberId}::uuid AND exited_at IS NULL
        AND entered_at <= ${addHours(now, -MAX_STAY_HOURS)}`;
    const cur = await db.visit.findFirst({ where: { tenantId, memberId, exitedAt: null } });
    if (cur?.branchId === branchId) return { created: false, visit: cur };
    if (cur) await db.visit.updateMany({ where: { id: cur.id, tenantId, exitedAt: null }, data: { exitedAt: now } }); // moved to another branch
    try {
      const visit = await db.visit.create({ data: { tenantId, branchId, memberId, source, staffId, enteredAt: now } });
      return { created: true, visit };
    } catch (e) {
      // visit_one_open_per_member: a concurrent check-in won
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const won = await db.visit.findFirst({ where: { tenantId, memberId, exitedAt: null } });
        if (won) return { created: false, visit: won };
      }
      throw e;
    }
  }

  async checkOut(tenantId: string, staffId: string, visitId: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'visits.manage');
    const v = await db.visit.findFirst({ where: { id: visitId, tenantId }, select: { id: true, branchId: true, enteredAt: true } });
    if (!v) throw notFound('VISIT_NOT_FOUND');
    await requireStaffBranch(db, tenantId, staffId, v.branchId);
    const now = new Date();
    const done = await db.visit.updateMany({ where: { id: v.id, tenantId, exitedAt: null }, data: { exitedAt: now } });
    if (done.count === 0) throw conflict('VISIT_ALREADY_CLOSED');
    return { id: v.id, exitedAt: now, stayMinutes: Math.round((now.getTime() - v.enteredAt.getTime()) / 60_000) };
  }

  // ---------- 流量統計 ----------

  private async rows(tenantId: string, branchId: string, lo: Date, hi: Date): Promise<Row[]> {
    // visits that entered up to MAX_STAY before `lo` can still be inside at `lo`
    return this.prisma.db.visit.findMany({
      where: { tenantId, branchId, enteredAt: { gte: addHours(lo, -MAX_STAY_HOURS), lt: hi } },
      select: { memberId: true, enteredAt: true, exitedAt: true, source: true },
      orderBy: { enteredAt: 'asc' },
    });
  }

  private async prepare(tenantId: string, staffId: string, branchId: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'traffic.view');
    await requireStaffBranch(db, tenantId, staffId, branchId);
    return (await this.settings.effective(tenantId, branchId)).timezone;
  }

  /** 單日: entries, unique members, the occupancy curve and its peak, entries per hour, vs the same weekday last week. */
  async day(tenantId: string, staffId: string, branchId: string, dateArg?: string) {
    const tz = await this.prepare(tenantId, staffId, branchId);
    const now = new Date();
    const date = dateArg ?? localDate(now, tz);
    if (!isYmd(date)) throw badRequest('INVALID_INPUT', 'date must be YYYY-MM-DD');
    const lo = zonedInstant(date, '00:00', tz);
    const hi = zonedInstant(localDate(addHours(lo, 36), tz), '00:00', tz);
    const prevLo = addDays(lo, -7);
    const [all, prevAll] = await Promise.all([this.rows(tenantId, branchId, lo, hi), this.rows(tenantId, branchId, prevLo, addDays(hi, -7))]);
    const entries = all.filter((v) => v.enteredAt >= lo);
    const prevEntries = prevAll.filter((v) => v.enteredAt >= prevLo);
    // same weekday last week, up to the same time of day when looking at today
    const isToday = now >= lo && now < hi;
    const prevCut = isToday ? addDays(now, -7) : addDays(hi, -7);
    const prevSoFar = prevEntries.filter((v) => v.enteredAt < prevCut);

    const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, entries: 0 }));
    for (const v of entries) hourly[localHour(v.enteredAt, tz)].entries++;
    const { samples, peak } = occupancy(all, lo, hi, now);
    const unique = new Set(entries.map((v) => v.memberId)).size;
    const prevUnique = new Set(prevSoFar.map((v) => v.memberId)).size;
    return {
      date,
      timezone: tz,
      isToday,
      maxStayHours: MAX_STAY_HOURS,
      visits: entries.length,
      uniqueMembers: unique,
      peak,
      avgStayMinutes: avgStayMinutes(entries, now),
      sources: { COUNTER: entries.filter((v) => v.source === 'COUNTER').length, CLASS: entries.filter((v) => v.source === 'CLASS').length },
      compare: {
        date: localDate(prevLo, tz),
        visits: prevSoFar.length,
        uniqueMembers: prevUnique,
        visitsChangePct: pct(entries.length, prevSoFar.length),
        uniqueChangePct: pct(unique, prevUnique),
        /** last week's full-day curve, for the overlay */
        timeline: occupancy(prevAll, prevLo, addDays(hi, -7), now).samples.map((s) => s.inside),
      },
      timeline: samples.map((s) => ({ at: s.at, inside: s.inside })),
      hourly,
    };
  }

  /** 單月: daily entries / unique / peak, totals vs the same span of last month, weekday × hour pattern, new vs returning. */
  async month(tenantId: string, staffId: string, branchId: string, monthArg?: string) {
    const tz = await this.prepare(tenantId, staffId, branchId);
    const now = new Date();
    const month = monthArg ?? localDate(now, tz).slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest('INVALID_INPUT', 'month must be YYYY-MM');
    const [y, m] = month.split('-').map(Number);
    const ymd = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
    const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lo = zonedInstant(ymd(y, m, 1), '00:00', tz);
    const hi = zonedInstant(ymd(y, m + 1, 1), '00:00', tz);
    const all = await this.rows(tenantId, branchId, lo, hi);
    const entries = all.filter((v) => v.enteredAt >= lo);

    const days = Array.from({ length: daysIn }, (_, i) => ymd(y, m, i + 1));
    const elapsed = days.filter((d) => zonedInstant(d, '00:00', tz) <= now);
    const byDay = new Map<string, Row[]>(days.map((d) => [d, []]));
    for (const v of entries) byDay.get(localDate(v.enteredAt, tz))?.push(v);
    const daily = days.map((d) => {
      const dlo = zonedInstant(d, '00:00', tz);
      const list = byDay.get(d)!;
      const near = all.filter((v) => v.enteredAt.getTime() >= dlo.getTime() - MAX_STAY_MS && v.enteredAt.getTime() < dlo.getTime() + 86_400_000);
      const future = dlo > now;
      return {
        date: d,
        visits: list.length,
        uniqueMembers: new Set(list.map((v) => v.memberId)).size,
        peak: future ? 0 : occupancy(near, dlo, addDays(dlo, 1), now).peak.inside,
        future,
      };
    });

    // weekday × hour: average entries per occurrence of that weekday so far
    const weekdayCount = Array(7).fill(0);
    for (const d of elapsed) weekdayCount[weekday(d)]++;
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const v of entries) grid[weekday(localDate(v.enteredAt, tz))][localHour(v.enteredAt, tz)]++;
    const weekdayHour = grid.map((row, wd) => row.map((n) => (weekdayCount[wd] ? Math.round((n / weekdayCount[wd]) * 10) / 10 : 0)));

    // last month over the same number of days (a month in progress is compared with the same span)
    const span = elapsed.length;
    const plo = zonedInstant(ymd(y, m - 1, 1), '00:00', tz);
    const pDaysIn = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    const isCurrent = now >= lo && now < hi;
    const phi = isCurrent ? new Date(plo.getTime() + Math.min(now.getTime() - lo.getTime(), pDaysIn * 86_400_000)) : lo;
    const prevRows = (await this.rows(tenantId, branchId, plo, phi)).filter((v) => v.enteredAt >= plo);

    const memberIds = [...new Set(entries.map((v) => v.memberId))];
    const firsts = memberIds.length
      ? await this.prisma.db.visit.groupBy({ by: ['memberId'], where: { tenantId, memberId: { in: memberIds } }, _min: { enteredAt: true } })
      : [];
    const newMembers = firsts.filter((f) => f._min.enteredAt && f._min.enteredAt >= lo).length;

    const counts = new Map<string, number>();
    for (const v of entries) counts.set(v.memberId, (counts.get(v.memberId) ?? 0) + 1);
    const topIds = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const names = topIds.length
      ? await this.prisma.db.member.findMany({ where: { tenantId, id: { in: topIds.map(([id]) => id) } }, select: { id: true, name: true } })
      : [];

    const busiest = daily.filter((d) => !d.future).reduce<(typeof daily)[number] | null>((b, d) => (!b || d.visits > b.visits ? d : b), null);
    const prevUnique = new Set(prevRows.map((v) => v.memberId)).size;
    return {
      month,
      timezone: tz,
      isCurrent,
      daysElapsed: span,
      visits: entries.length,
      uniqueMembers: memberIds.length,
      avgPerDay: span ? Math.round((entries.length / span) * 10) / 10 : 0,
      avgStayMinutes: avgStayMinutes(entries, now),
      busiestDay: busiest && busiest.visits > 0 ? { date: busiest.date, visits: busiest.visits } : null,
      peak: daily.reduce((b, d) => (d.peak > b.inside ? { inside: d.peak, date: d.date } : b), { inside: 0, date: null as string | null }),
      newMembers,
      returningMembers: memberIds.length - newMembers,
      sources: { COUNTER: entries.filter((v) => v.source === 'COUNTER').length, CLASS: entries.filter((v) => v.source === 'CLASS').length },
      compare: {
        month: ymd(y, m - 1, 1).slice(0, 7),
        sameSpan: isCurrent,
        visits: prevRows.length,
        uniqueMembers: prevUnique,
        visitsChangePct: pct(entries.length, prevRows.length),
        uniqueChangePct: pct(memberIds.length, prevUnique),
      },
      daily,
      weekdayHour,
      topMembers: topIds.map(([id, visits]) => ({ id, name: names.find((n) => n.id === id)?.name ?? '', visits })),
    };
  }
}
