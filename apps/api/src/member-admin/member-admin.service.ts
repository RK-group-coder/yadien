import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BookingService } from '../booking/booking.service';
import { CoursesService } from '../courses/courses.service';
import { StaffService } from '../staff/staff.service';
import { badRequest, conflict, notFound, UUID_RE } from '../common/errors';
import { requirePermission, requireStaffBranch } from '../common/permissions';
import { addDays, dateOnly, isYmd, localDate, quotaPeriod } from '../common/time';

const PHONE_RE = /^09\d{8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const asDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((asDate(b).getTime() - asDate(a).getTime()) / 86_400_000);

export interface MemberInput { name?: string; phone?: string; email?: string | null; note?: string | null; status?: 'ACTIVE' | 'SUSPENDED'; customFields?: Record<string, unknown> }
export interface FieldDefInput { label?: string; type?: 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT'; options?: string[]; required?: boolean; active?: boolean; sortOrder?: number }
const FIELD_TYPES = ['TEXT', 'NUMBER', 'DATE', 'SELECT'] as const;

export interface ProxyPayment { paymentSource: 'WALLET' | 'MEMBERSHIP'; walletId?: string; membershipId?: string }

/**
 * 會員管理 (staff): member detail / create / edit, 請假・銷假 on a membership, and 代約 — booking a group
 * class for a member, or opening a 1-on-1 slot and booking it — through the same BookingService checks
 * the member app uses (seats, credits, quota, payment).
 */
@Injectable()
export class MemberAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly bookings: BookingService,
    private readonly courses: CoursesService,
    private readonly staff: StaffService,
  ) {}

  async detail(tenantId: string, memberId: string) {
    const db = this.prisma.db;
    const now = new Date();
    const m = await db.member.findFirst({
      where: { id: memberId, tenantId },
      select: {
        id: true, name: true, phone: true, email: true, note: true, customFields: true, status: true, createdAt: true,
        memberships: {
          where: { tenantId },
          orderBy: { contractStart: 'desc' },
          select: {
            id: true, status: true, contractStart: true, contractEnd: true, paidThrough: true, billingMode: true,
            passPlan: { select: { id: true, name: true, monthlyPrice: true } },
            leaves: { where: { tenantId }, orderBy: { createdAt: 'desc' }, select: { id: true, startDate: true, endDate: true, endedAt: true, days: true, reason: true } },
          },
        },
        wallets: { where: { tenantId }, orderBy: { expiresAt: 'desc' }, select: { id: true, balance: true, expiresAt: true, createdAt: true, ticketType: { select: { name: true } }, ticketPlan: { select: { name: true, credits: true } } } },
        bookings: {
          where: { tenantId },
          orderBy: { session: { startAt: 'desc' } },
          take: 15,
          select: { id: true, status: true, paymentSource: true, session: { select: { startAt: true, course: { select: { name: true } }, coach: { select: { name: true } } } } },
        },
        sales: { where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, createdAt: true, total: true, paymentMethod: true, items: { select: { name: true, qty: true } } } },
        _count: { select: { visits: true } },
      },
    });
    if (!m) throw notFound('MEMBER_NOT_FOUND');
    const { _count, wallets, ...rest } = m;
    const [fields, transfers] = await Promise.all([
      db.memberFieldDef.findMany({ where: { tenantId, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      this.transfers(tenantId, memberId),
    ]);
    return {
      ...rest,
      fields,
      transfers,
      visitCount: _count.visits,
      wallets: wallets.map((w) => ({ ...w, usable: w.balance > 0 && w.expiresAt > now })),
    };
  }

  static parseMember(body: any, partial = false): MemberInput {
    const b = body ?? {};
    const out: MemberInput = {};
    if (!partial || b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 30) throw badRequest('INVALID_INPUT', 'name must be 1..30 characters');
      out.name = b.name.trim();
    }
    if (!partial || b.phone !== undefined) {
      const p = typeof b.phone === 'string' ? b.phone.replace(/[\s-]/g, '') : '';
      if (!PHONE_RE.test(p)) throw badRequest('INVALID_PHONE', 'phone must be 09xxxxxxxx');
      out.phone = p;
    }
    if (b.email !== undefined) {
      const e = b.email == null ? '' : String(b.email).trim();
      if (e && (!EMAIL_RE.test(e) || e.length > 120)) throw badRequest('INVALID_EMAIL', 'email is not valid');
      out.email = e || null;
    }
    if (b.note !== undefined) out.note = b.note == null ? null : String(b.note).trim().slice(0, 500) || null;
    if (b.customFields !== undefined) {
      if (b.customFields === null || typeof b.customFields !== 'object' || Array.isArray(b.customFields)) throw badRequest('INVALID_INPUT', 'customFields must be an object');
      out.customFields = b.customFields;
    }
    if (b.status !== undefined) {
      if (b.status !== 'ACTIVE' && b.status !== 'SUSPENDED') throw badRequest('INVALID_INPUT', 'status must be ACTIVE or SUSPENDED');
      out.status = b.status;
    }
    return out;
  }

  async create(tenantId: string, staffId: string, input: MemberInput) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const customFields = await this.checkCustomFields(tenantId, {}, input.customFields ?? {}, true);
    try {
      return await db.member.create({ data: { tenantId, name: input.name!, phone: input.phone!, email: input.email ?? null, note: input.note ?? null, customFields } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('MEMBER_PHONE_TAKEN');
      throw e;
    }
  }

  async update(tenantId: string, staffId: string, memberId: string, input: MemberInput) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const cur = await db.member.findFirst({ where: { id: memberId, tenantId }, select: { customFields: true } });
    if (!cur) throw notFound('MEMBER_NOT_FOUND');
    const { customFields: patch, ...rest } = input;
    const data: Prisma.MemberUpdateInput = { ...rest };
    if (patch) data.customFields = await this.checkCustomFields(tenantId, cur.customFields as Record<string, unknown>, patch, true);
    try {
      return await db.member.update({ where: { id: memberId, tenantId }, data });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('MEMBER_PHONE_TAKEN');
      throw e;
    }
  }

  // ---------- 自訂會員欄位 ----------

  async fieldDefs(tenantId: string) {
    return this.prisma.db.memberFieldDef.findMany({ where: { tenantId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  }

  static parseFieldDef(body: any, partial = false): FieldDefInput {
    const b = body ?? {};
    const out: FieldDefInput = {};
    if (!partial || b.label !== undefined) {
      if (typeof b.label !== 'string' || !b.label.trim() || b.label.trim().length > 20) throw badRequest('INVALID_INPUT', 'label must be 1..20 characters');
      out.label = b.label.trim();
    }
    if (!partial) {
      if (!FIELD_TYPES.includes(b.type)) throw badRequest('INVALID_INPUT', 'type must be TEXT, NUMBER, DATE or SELECT');
      out.type = b.type;
    }
    if (b.options !== undefined) {
      if (!Array.isArray(b.options)) throw badRequest('INVALID_INPUT', 'options must be an array');
      const opts = [...new Set(b.options.map((o: unknown) => String(o ?? '').trim()).filter(Boolean))] as string[];
      if (opts.length > 20 || opts.some((o) => o.length > 20)) throw badRequest('INVALID_INPUT', 'at most 20 options of 20 characters');
      out.options = opts;
    }
    for (const k of ['required', 'active'] as const) {
      if (b[k] !== undefined) {
        if (typeof b[k] !== 'boolean') throw badRequest('INVALID_INPUT', `${k} must be boolean`);
        out[k] = b[k];
      }
    }
    if (b.sortOrder !== undefined) {
      if (!Number.isInteger(b.sortOrder) || b.sortOrder < 0 || b.sortOrder > 999) throw badRequest('INVALID_INPUT', 'sortOrder must be 0..999');
      out.sortOrder = b.sortOrder;
    }
    return out;
  }

  async createFieldDef(tenantId: string, staffId: string, input: FieldDefInput) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'settings.manage');
    if (input.type === 'SELECT' && !input.options?.length) throw badRequest('INVALID_INPUT', 'a SELECT field needs options');
    const count = await db.memberFieldDef.count({ where: { tenantId } });
    if (count >= 30) throw conflict('TOO_MANY_FIELDS');
    return db.memberFieldDef.create({
      data: {
        tenantId, key: `f_${randomUUID().slice(0, 8)}`, label: input.label!, type: input.type!,
        options: input.type === 'SELECT' ? input.options! : [], required: input.required ?? false, active: input.active ?? true, sortOrder: input.sortOrder ?? count,
      },
    });
  }

  async updateFieldDef(tenantId: string, staffId: string, id: string, input: FieldDefInput) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'settings.manage');
    const cur = await db.memberFieldDef.findFirst({ where: { id, tenantId } });
    if (!cur) throw notFound('FIELD_NOT_FOUND');
    if (cur.type === 'SELECT' && input.options && !input.options.length) throw badRequest('INVALID_INPUT', 'a SELECT field needs options');
    const { type: _ignored, ...data } = input;
    if (cur.type !== 'SELECT') delete data.options;
    return db.memberFieldDef.update({ where: { id, tenantId }, data });
  }

  /**
   * Merge a patch of custom field values into the stored ones, validated against the active definitions.
   * Unknown / retired keys in the patch are ignored; null or '' clears a value. Required fields must end up filled.
   */
  private async checkCustomFields(tenantId: string, current: Record<string, unknown>, patch: Record<string, unknown>, enforceRequired: boolean) {
    const defs = await this.prisma.db.memberFieldDef.findMany({ where: { tenantId, active: true } });
    const out: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(current ?? {})) if (typeof v === 'string' || typeof v === 'number') out[k] = v;
    for (const d of defs) {
      if (!(d.key in patch)) continue;
      const raw = patch[d.key];
      if (raw === null || raw === undefined || raw === '') {
        delete out[d.key];
        continue;
      }
      const bad = () => badRequest('INVALID_CUSTOM_FIELD', `「${d.label}」格式不正確`);
      if (d.type === 'NUMBER') {
        const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
        if (!Number.isFinite(n) || Math.abs(n) > 1e9) throw bad();
        out[d.key] = n;
      } else if (d.type === 'DATE') {
        if (!isYmd(raw)) throw bad();
        out[d.key] = raw as string;
      } else if (d.type === 'SELECT') {
        if (typeof raw !== 'string' || !d.options.includes(raw)) throw bad();
        out[d.key] = raw;
      } else {
        const t = String(raw).trim();
        if (t.length > 200) throw bad();
        if (t) out[d.key] = t;
        else delete out[d.key];
      }
    }
    if (enforceRequired) {
      const missing = defs.find((d) => d.required && (out[d.key] === undefined || out[d.key] === ''));
      if (missing) throw badRequest('CUSTOM_FIELD_REQUIRED', `請填寫「${missing.label}」`);
    }
    return out;
  }

  // ---------- 轉讓 ----------

  private async transfers(tenantId: string, memberId: string) {
    const db = this.prisma.db;
    const rows = await db.memberTransfer.findMany({
      where: { tenantId, OR: [{ fromMemberId: memberId }, { toMemberId: memberId }] },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    if (!rows.length) return [];
    const ids = [...new Set(rows.flatMap((r) => [r.fromMemberId, r.toMemberId]))];
    const staffIds = [...new Set(rows.map((r) => r.staffId))];
    const walletIds = [...new Set(rows.map((r) => r.walletId).filter((x): x is string => !!x))];
    const msIds = [...new Set(rows.map((r) => r.membershipId).filter((x): x is string => !!x))];
    const [members, staff, wallets, mss] = await Promise.all([
      db.member.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true } }),
      db.staff.findMany({ where: { tenantId, id: { in: staffIds } }, select: { id: true, name: true } }),
      db.memberWallet.findMany({ where: { tenantId, id: { in: walletIds } }, select: { id: true, ticketType: { select: { name: true } } } }),
      db.membership.findMany({ where: { tenantId, id: { in: msIds } }, select: { id: true, passPlan: { select: { name: true } } } }),
    ]);
    const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? '—';
    return rows.map((r) => ({
      id: r.id, kind: r.kind, createdAt: r.createdAt, credits: r.credits, note: r.note,
      direction: r.fromMemberId === memberId ? ('OUT' as const) : ('IN' as const),
      from: { id: r.fromMemberId, name: name(members, r.fromMemberId) },
      to: { id: r.toMemberId, name: name(members, r.toMemberId) },
      item: r.kind === 'WALLET' ? wallets.find((w) => w.id === r.walletId)?.ticketType.name ?? '票券' : mss.find((m) => m.id === r.membershipId)?.passPlan.name ?? '方案',
      staff: name(staff, r.staffId),
    }));
  }

  private static parseTransfer(body: any) {
    const toMemberId = body?.toMemberId;
    if (typeof toMemberId !== 'string' || !UUID_RE.test(toMemberId)) throw badRequest('INVALID_INPUT', 'toMemberId is required');
    const note = body?.note == null ? null : String(body.note).trim().slice(0, 100) || null;
    return { toMemberId, note };
  }

  private async transferTarget(tx: Tx, tenantId: string, fromMemberId: string, toMemberId: string) {
    if (fromMemberId === toMemberId) throw badRequest('SAME_MEMBER', 'cannot transfer to the same member');
    const to = await tx.member.findFirst({ where: { id: toMemberId, tenantId }, select: { id: true, status: true } });
    if (!to) throw notFound('MEMBER_NOT_FOUND');
    if (to.status !== 'ACTIVE') throw conflict('MEMBER_SUSPENDED');
  }

  /**
   * 票券／點數轉讓: move `credits` (all or part) of a usable wallet to another member. The receiver gets a
   * new wallet with the same ticket type, unit value and expiry; both sides get a TRANSFER transaction.
   */
  async transferWallet(tenantId: string, staffId: string, walletId: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const { toMemberId, note } = MemberAdminService.parseTransfer(body);
    const credits = body?.credits;
    if (!Number.isInteger(credits) || credits < 1 || credits > 10_000) throw badRequest('INVALID_INPUT', 'credits must be a positive integer');
    return db.$transaction(async (tx) => {
      const w = await tx.memberWallet.findFirst({ where: { id: walletId, tenantId } });
      if (!w) throw notFound('WALLET_NOT_FOUND');
      if (w.expiresAt <= new Date()) throw conflict('WALLET_EXPIRED');
      await this.transferTarget(tx, tenantId, w.memberId, toMemberId);
      const taken = await tx.memberWallet.updateMany({ where: { id: w.id, tenantId, balance: { gte: credits } }, data: { balance: { decrement: credits } } });
      if (taken.count === 0) throw conflict('INSUFFICIENT_CREDITS');
      const nw = await tx.memberWallet.create({
        data: { tenantId, memberId: toMemberId, ticketTypeId: w.ticketTypeId, ticketPlanId: w.ticketPlanId, balance: credits, unitValue: w.unitValue, expiresAt: w.expiresAt },
      });
      await tx.walletTransaction.createMany({
        data: [
          { tenantId, walletId: w.id, delta: -credits, reason: 'TRANSFER' },
          { tenantId, walletId: nw.id, delta: credits, reason: 'TRANSFER' },
        ],
      });
      return tx.memberTransfer.create({ data: { tenantId, kind: 'WALLET', fromMemberId: w.memberId, toMemberId, walletId: w.id, newWalletId: nw.id, credits, note, staffId } });
    });
  }

  /** 方案轉讓: hand a whole membership (contract, payments, quota) to another member. Not while classes are booked on it. */
  async transferMembership(tenantId: string, staffId: string, membershipId: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const { toMemberId, note } = MemberAdminService.parseTransfer(body);
    return db.$transaction(async (tx) => {
      const ms = await tx.membership.findFirst({ where: { id: membershipId, tenantId }, select: { id: true, memberId: true, status: true } });
      if (!ms) throw notFound('MEMBERSHIP_NOT_FOUND');
      if (ms.status !== 'ACTIVE') throw conflict('MEMBERSHIP_INACTIVE');
      await this.transferTarget(tx, tenantId, ms.memberId, toMemberId);
      const booked = await tx.booking.count({ where: { tenantId, membershipId: ms.id, status: 'BOOKED', session: { startAt: { gt: new Date() } } } });
      if (booked > 0) throw conflict('MEMBERSHIP_HAS_BOOKINGS');
      const moved = await tx.membership.updateMany({ where: { id: ms.id, tenantId, memberId: ms.memberId, status: 'ACTIVE' }, data: { memberId: toMemberId } });
      if (moved.count === 0) throw conflict('MEMBERSHIP_INACTIVE');
      return tx.memberTransfer.create({ data: { tenantId, kind: 'MEMBERSHIP', fromMemberId: ms.memberId, toMemberId, membershipId: ms.id, note, staffId } });
    });
  }

  // ---------- 匯出 ----------

  /** 會員名單 CSV (same filters as the list; Excel-friendly BOM; cells starting with = + - @ are neutralised). */
  async exportCsv(tenantId: string, staffId: string, o: { q?: string; filter?: string }) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const [list, defs] = await Promise.all([
      this.staff.memberList(tenantId, { ...o, all: true }),
      db.memberFieldDef.findMany({ where: { tenantId, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    ]);
    const ymd = (d: Date | null | undefined) => (d ? localDate(d, 'Asia/Taipei') : '');
    const cell = (v: unknown) => {
      let t = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
      return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const head = ['姓名', '手機', 'Email', '狀態', '加入日期', '方案', '方案到期', '繳費至', '票券餘額', '最近上課', '最近入館', ...defs.map((d) => d.label)];
    const lines = list.rows.map((m) => [
      m.name, m.phone, m.email ?? '', m.status === 'ACTIVE' ? '正常' : '停權', ymd(m.createdAt),
      m.membership?.plan ?? '', ymd(m.membership?.contractEnd), ymd(m.membership?.paidThrough),
      m.wallets.map((w) => `${w.name} ${w.balance}`).join('；'),
      m.lastBooking ? `${ymd(m.lastBooking.startAt)} ${m.lastBooking.course}` : '', ymd(m.lastVisit),
      ...defs.map((d) => m.customFields?.[d.key] ?? ''),
    ]);
    return '﻿' + [head, ...lines].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  // ---------- 請假 ----------

  /** Start a leave today until `endDate` (inclusive). The membership is PAUSED: no plan bookings meanwhile. */
  async startLeave(tenantId: string, staffId: string, membershipId: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const endDate = body?.endDate;
    const reason = body?.reason == null ? null : String(body.reason).trim().slice(0, 100) || null;
    if (!isYmd(endDate)) throw badRequest('INVALID_INPUT', 'endDate must be YYYY-MM-DD');
    const today = localDate(new Date(), 'Asia/Taipei');
    if (endDate < today) throw badRequest('INVALID_INPUT', 'endDate is in the past');
    if (daysBetween(today, endDate) > 365) throw badRequest('LEAVE_TOO_LONG', 'at most one year');
    return db.$transaction(async (tx) => {
      const flipped = await tx.membership.updateMany({ where: { id: membershipId, tenantId, status: 'ACTIVE' }, data: { status: 'PAUSED' } });
      if (flipped.count === 0) {
        const ms = await tx.membership.findFirst({ where: { id: membershipId, tenantId }, select: { status: true } });
        if (!ms) throw notFound('MEMBERSHIP_NOT_FOUND');
        throw conflict(ms.status === 'PAUSED' ? 'ALREADY_ON_LEAVE' : 'MEMBERSHIP_INACTIVE');
      }
      return tx.membershipLeave.create({ data: { tenantId, membershipId, startDate: asDate(today), endDate: asDate(endDate), reason, staffId } });
    });
  }

  /** 銷假: end the open leave, re-activate, and push contract_end out by the days taken (at least 1). */
  async endLeave(tenantId: string, staffId: string, membershipId: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'members.manage');
    const today = localDate(new Date(), 'Asia/Taipei');
    return db.$transaction(async (tx) => {
      const leave = await tx.membershipLeave.findFirst({ where: { tenantId, membershipId, endedAt: null } });
      if (!leave) throw conflict('NOT_ON_LEAVE');
      const days = Math.max(1, daysBetween(dateOnly(leave.startDate), today));
      await tx.membershipLeave.updateMany({ where: { id: leave.id, tenantId, endedAt: null }, data: { endedAt: new Date(), days } });
      const ms = await tx.membership.findFirstOrThrow({ where: { id: membershipId, tenantId } });
      await tx.membership.update({
        where: { id: ms.id, tenantId },
        data: { status: 'ACTIVE', ...(ms.contractEnd ? { contractEnd: addDays(ms.contractEnd, days) } : {}) },
      });
      return { membershipId, days, contractEnd: ms.contractEnd ? addDays(ms.contractEnd, days) : null };
    });
  }

  // ---------- 代約 ----------

  /** Ways this member could pay for this class (the server re-checks everything on booking). */
  async paymentOptions(tenantId: string, memberId: string, sessionId: string) {
    const db = this.prisma.db;
    const s = await db.session.findFirst({ where: { id: sessionId, tenantId }, select: { startAt: true, branchId: true, course: { select: { categoryId: true } } } });
    if (!s) throw notFound('SESSION_NOT_FOUND');
    const tz = (await this.settings.effective(tenantId, s.branchId)).timezone;
    const day = asDate(localDate(s.startAt, tz));
    const period = quotaPeriod(s.startAt, tz);
    const cat = s.course.categoryId;
    const [wallets, memberships] = await Promise.all([
      db.memberWallet.findMany({
        where: { tenantId, memberId, balance: { gt: 0 }, expiresAt: { gte: s.startAt }, ticketType: { OR: [{ categoryId: null }, { categoryId: cat }] } },
        orderBy: { expiresAt: 'asc' },
        select: { id: true, balance: true, expiresAt: true, ticketType: { select: { name: true } } },
      }),
      db.membership.findMany({
        where: { tenantId, memberId, status: 'ACTIVE', contractStart: { lte: day }, OR: [{ contractEnd: null }, { contractEnd: { gte: day } }] },
        select: {
          id: true, paidThrough: true, passPlan: { select: { name: true, entitlements: { where: { tenantId, categoryId: cat }, select: { perMonth: true } } } },
          addons: { where: { tenantId, startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }], planAddon: { categoryId: cat } }, select: { id: true, planAddon: { select: { perMonth: true } } } },
          usages: { where: { tenantId, categoryId: cat, period }, select: { sourceKey: true, used: true, quota: true } },
        },
      }),
    ]);
    const options: { paymentSource: 'WALLET' | 'MEMBERSHIP'; id: string; label: string; detail: string; ok: boolean; reason?: string }[] = [];
    for (const ms of memberships) {
      const sources = [
        ...ms.passPlan.entitlements.map((e) => ({ key: 'base', perMonth: e.perMonth })),
        ...ms.addons.map((a) => ({ key: a.id, perMonth: a.planAddon.perMonth })),
      ];
      if (!sources.length) continue;
      const left = sources.map((x) => (x.perMonth === null ? Infinity : x.perMonth - (ms.usages.find((u) => u.sourceKey === x.key)?.used ?? 0)));
      const best = Math.max(...left);
      const paid = !!ms.paidThrough && ms.paidThrough >= day;
      options.push({
        paymentSource: 'MEMBERSHIP', id: ms.id, label: ms.passPlan.name,
        detail: best === Infinity ? '本月無限堂' : `本月剩 ${Math.max(0, best)} 堂`,
        ok: paid && best > 0,
        reason: !paid ? '本月未繳費' : best <= 0 ? '本月堂數已用完' : undefined,
      });
    }
    for (const w of wallets) options.push({ paymentSource: 'WALLET', id: w.id, label: w.ticketType.name, detail: `剩 ${w.balance} 堂／點 · 到期 ${localDate(w.expiresAt, tz)}`, ok: true });
    return { options };
  }

  static parsePayment(b: any): ProxyPayment {
    if (b?.paymentSource === 'WALLET' && typeof b.walletId === 'string' && UUID_RE.test(b.walletId)) return { paymentSource: 'WALLET', walletId: b.walletId };
    if (b?.paymentSource === 'MEMBERSHIP' && typeof b.membershipId === 'string' && UUID_RE.test(b.membershipId)) return { paymentSource: 'MEMBERSHIP', membershipId: b.membershipId };
    throw badRequest('INVALID_INPUT', 'paymentSource with walletId or membershipId is required');
  }

  /** 代約團課 */
  async proxyBook(tenantId: string, staffId: string, body: any, idemKey: string | undefined) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'booking.proxy');
    const memberId = body?.memberId;
    const sessionId = body?.sessionId;
    if (typeof memberId !== 'string' || !UUID_RE.test(memberId) || typeof sessionId !== 'string' || !UUID_RE.test(sessionId)) throw badRequest('INVALID_INPUT', 'memberId and sessionId are required');
    const s = await db.session.findFirst({ where: { id: sessionId, tenantId }, select: { branchId: true } });
    if (!s) throw notFound('SESSION_NOT_FOUND');
    await requireStaffBranch(db, tenantId, staffId, s.branchId);
    if (!(await db.member.findFirst({ where: { id: memberId, tenantId }, select: { id: true } }))) throw notFound('MEMBER_NOT_FOUND');
    const input = BookingService.parseBookInput({ ...MemberAdminService.parsePayment(body), sessionId }, idemKey);
    return this.bookings.book(tenantId, memberId, input);
  }

  /**
   * 約私課: open a private class (capacity 1, bookable right away) for the coach / room / time, then book
   * the member into it. If the booking is refused (no credits…), the class is removed again.
   */
  async proxyPrivate(tenantId: string, staffId: string, body: any, idemKey: string | undefined) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'booking.proxy');
    const memberId = body?.memberId;
    if (typeof memberId !== 'string' || !UUID_RE.test(memberId)) throw badRequest('INVALID_INPUT', 'memberId is required');
    if (!(await db.member.findFirst({ where: { id: memberId, tenantId }, select: { id: true } }))) throw notFound('MEMBER_NOT_FOUND');
    const payment = MemberAdminService.parsePayment(body);
    const sched = CoursesService.parseScheduleInput({ ...body, capacity: 1, minSize: 1, repeatWeeks: 1 });
    for (const f of ['branchId', 'courseId', 'coachId', 'roomId'] as const) {
      if (typeof sched[f] !== 'string' || !UUID_RE.test(sched[f])) throw badRequest('INVALID_INPUT', `${f} must be a UUID`);
    }
    const course = await db.course.findFirst({ where: { id: sched.courseId, tenantId }, select: { type: true } });
    if (!course) throw notFound('COURSE_NOT_FOUND');
    if (course.type !== 'PRIVATE') throw badRequest('NOT_PRIVATE_COURSE', '請選擇私人課程');
    const created = await this.courses.createSessions(tenantId, staffId, sched, { requirePermission: 'booking.proxy', openNow: true });
    const sessionId = created.created[0].id;
    try {
      const input = BookingService.parseBookInput({ ...payment, sessionId }, idemKey ?? randomUUID());
      return await this.bookings.book(tenantId, memberId, input);
    } catch (e) {
      await db.session.deleteMany({ where: { id: sessionId, tenantId, bookedCount: 0 } }).catch(() => undefined);
      throw e;
    }
  }
}
