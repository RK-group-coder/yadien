import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService, Tx, TX_OPTIONS } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CoachWorkspaceService } from './coach-workspace.service';
import { badRequest, conflict, notFound } from '../common/errors';
import { requirePermission, requireStaffBranch } from '../common/permissions';
import { quotaPeriod, zonedInstant } from '../common/time';

export const COACH_PAY_POLICY = '金額為整數新台幣。固定金額為本館每月金額；跨館須分別設定及核對，不自動合併。以分館時區的開課月份歸屬，按計算截止時間已結束、未停課且至少一人核銷的課程計堂數；人次只計已核銷的預約，取消與未到不計。固定金額不按堂數、到職日或假別比例分攤。未結算月份使用目前設定；已確認月份保留不可覆寫的快照。本功能不代表已付款，不計稅額、扣款、保險或獎金。';
type RuleInput = { baseSalary: number; perSession: number; perAttendee: number };

@Injectable()
export class CoachPayrollService {
  constructor(private readonly prisma: PrismaService, private readonly settings: SettingsService, private readonly workspace: CoachWorkspaceService) {}

  private async managerScope(tenantId: string, staffId: string, branchId: string) {
    await requirePermission(this.prisma.db, tenantId, staffId, 'coach-payroll.manage');
    await requireStaffBranch(this.prisma.db, tenantId, staffId, branchId);
    return (await this.settings.effective(tenantId, branchId)).timezone;
  }

  private monthRange(value: string | undefined, timezone: string) {
    const month = value ?? quotaPeriod(new Date(), timezone);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || +month.slice(0, 4) < 2000 || +month.slice(0, 4) > 2100) {
      throw badRequest('INVALID_MONTH', '月份需為 YYYY-MM，年份介於 2000–2100');
    }
    const [year, m] = month.split('-').map(Number);
    const next = `${m === 12 ? year + 1 : year}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
    return { month, lo: zonedInstant(`${month}-01`, '00:00', timezone), hi: zonedInstant(`${next}-01`, '00:00', timezone) };
  }

  private async calculate(db: Tx, tenantId: string, branchId: string, coachId: string, month: string, timezone: string, cutoffAt = new Date()) {
    const { lo, hi } = this.monthRange(month, timezone);
    const coach = await db.coach.findFirst({
      where: { tenantId, id: coachId, branches: { some: { tenantId, branchId } } },
      select: { id: true, name: true, type: true },
    });
    if (!coach) throw notFound('COACH_NOT_AT_BRANCH');
    const [rule, settlement, rows] = await Promise.all([
      db.coachPayRule.findFirst({ where: { tenantId, branchId, coachId } }),
      db.coachPaySettlement.findFirst({ where: { tenantId, branchId, coachId, month } }),
      db.session.findMany({
        where: { tenantId, branchId, coachId, status: 'NORMAL', startAt: { gte: lo, lt: hi, lte: cutoffAt }, bookings: { some: { tenantId, status: 'REDEEMED' } } },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
        select: { id: true, startAt: true, minutes: true, course: { select: { name: true } }, bookings: { where: { tenantId, status: 'REDEEMED' }, select: { id: true }, orderBy: { id: 'asc' } } },
      }),
    ]);
    const sourceSessions = rows.filter((s) => s.startAt.getTime() + s.minutes * 60_000 <= cutoffAt.getTime()).map((s) => ({
      sessionId: s.id, course: s.course.name, startAt: s.startAt.toISOString(), minutes: s.minutes,
      attendeeCount: s.bookings.length, bookingIds: s.bookings.map((b) => b.id),
    }));
    const baseSalary = rule?.baseSalary ?? 0;
    const perSession = rule?.perSession ?? 0;
    const perAttendee = rule?.perAttendee ?? 0;
    const sessionCount = sourceSessions.length;
    const attendeeCount = sourceSessions.reduce((sum, s) => sum + s.attendeeCount, 0);
    const sessionAmount = perSession * sessionCount;
    const attendeeAmount = perAttendee * attendeeCount;
    const total = baseSalary + sessionAmount + attendeeAmount;
    if (![sessionAmount, attendeeAmount, total].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 2_147_483_647)) throw badRequest('PAYROLL_AMOUNT_TOO_LARGE', '計算金額超出可儲存範圍，請調整規則');
    // Does not include the wall-clock tick: unchanged data yields a stable confirmation token.
    const previewToken = createHash('sha256').update(JSON.stringify({
      tenantId, branchId, coachId, month, timezone, ruleUpdatedAt: rule?.updatedAt.toISOString() ?? null,
      baseSalary, perSession, perAttendee, sourceSessions, policy: COACH_PAY_POLICY,
    })).digest('hex');
    return {
      coach, configured: !!rule,
      rule: rule ? { baseSalary, perSession, perAttendee, updatedAt: rule.updatedAt } : null,
      preview: { sessionCount, attendeeCount, baseSalary, sessionAmount, attendeeAmount, total, cutoffAt, previewToken },
      settlement, sourceSessions,
    };
  }

  private publicItem(item: Awaited<ReturnType<CoachPayrollService['calculate']>>) {
    const { sourceSessions: _sourceSessions, settlement, ...rest } = item;
    return { ...rest, settlement: settlement ? {
      id: settlement.id, month: settlement.month, baseSalary: settlement.baseSalary,
      perSession: settlement.perSession, perAttendee: settlement.perAttendee,
      sessionCount: settlement.sessionCount, attendeeCount: settlement.attendeeCount,
      sessionAmount: settlement.sessionAmount, attendeeAmount: settlement.attendeeAmount,
      total: settlement.total, cutoffAt: settlement.cutoffAt, finalizedAt: settlement.finalizedAt,
      currency: settlement.currency, timezone: settlement.timezone, policy: settlement.policy,
    } : null };
  }

  async own(tenantId: string, staffId: string, branchId: string, value?: string) {
    const { coach, timezone } = await this.workspace.scope(tenantId, staffId, branchId);
    const { month } = this.monthRange(value, timezone);
    return { ...this.publicItem(await this.calculate(this.prisma.db, tenantId, branchId, coach.id, month, timezone)), month, timezone, currency: 'TWD', policy: COACH_PAY_POLICY };
  }

  async list(tenantId: string, staffId: string, branchId: string, value?: string) {
    const timezone = await this.managerScope(tenantId, staffId, branchId);
    const { month } = this.monthRange(value, timezone);
    const coaches = await this.prisma.db.coach.findMany({ where: { tenantId, branches: { some: { tenantId, branchId } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true } });
    const cutoff = new Date();
    return {
      month, timezone, currency: 'TWD', policy: COACH_PAY_POLICY,
      canFinalize: month < quotaPeriod(cutoff, timezone),
      coaches: await Promise.all(coaches.map(async (c) => this.publicItem(await this.calculate(this.prisma.db, tenantId, branchId, c.id, month, timezone, cutoff)))),
    };
  }

  static parseRule(body: unknown): RuleInput {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('INVALID_INPUT', '請輸入薪資規則');
    const input = body as Record<string, unknown>;
    const keys = ['baseSalary', 'perSession', 'perAttendee'] as const;
    if (Object.keys(input).some((key) => !(keys as readonly string[]).includes(key))) throw badRequest('INVALID_INPUT', '薪資規則包含不支援的欄位');
    const result = {} as RuleInput;
    for (const key of keys) {
      const value = input[key];
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 10_000_000) throw badRequest('INVALID_INPUT', `${key} 需為 0–10,000,000 的整數新台幣`);
      result[key] = value;
    }
    return result;
  }

  async updateRule(tenantId: string, staffId: string, branchId: string, coachId: string, body: unknown) {
    await this.managerScope(tenantId, staffId, branchId);
    const input = CoachPayrollService.parseRule(body);
    if (!(await this.prisma.db.coachBranch.findFirst({ where: { tenantId, branchId, coachId } }))) throw notFound('COACH_NOT_AT_BRANCH');
    return this.prisma.db.coachPayRule.upsert({
      where: { tenantId, tenantId_branchId_coachId: { tenantId, branchId, coachId } },
      create: { tenantId, branchId, coachId, ...input, updatedBy: staffId },
      update: { ...input, updatedBy: staffId },
      select: { baseSalary: true, perSession: true, perAttendee: true, updatedAt: true },
    });
  }

  async finalize(tenantId: string, staffId: string, branchId: string, coachId: string, body: unknown) {
    const timezone = await this.managerScope(tenantId, staffId, branchId);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('INVALID_INPUT');
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => !['month', 'previewToken'].includes(key)) || typeof input.month !== 'string' || typeof input.previewToken !== 'string' || !/^[a-f0-9]{64}$/.test(input.previewToken)) throw badRequest('INVALID_INPUT', '需要月份與有效的預覽確認碼');
    const { month } = this.monthRange(input.month, timezone);
    if (month >= quotaPeriod(new Date(), timezone)) throw badRequest('PAYROLL_MONTH_OPEN', '只能確認已結束月份，目前月份僅供試算');
    try {
      return await this.prisma.db.$transaction(async (tx) => {
        const item = await this.calculate(tx, tenantId, branchId, coachId, month, timezone);
        if (item.settlement) throw conflict('SETTLEMENT_ALREADY_FINALIZED', '本月已確認，不可重複或覆寫');
        if (!item.rule) throw badRequest('PAYROLL_RULE_REQUIRED', '請先設定並儲存薪資規則');
        if (input.previewToken !== item.preview.previewToken) throw conflict('PAYROLL_PREVIEW_CHANGED', '課程、核銷或規則已有異動，請重新預覽');
        const { previewToken: _token, ...preview } = item.preview;
        const settlement = await tx.coachPaySettlement.create({ data: {
          tenantId, branchId, coachId, month, timezone, currency: 'TWD',
          ...preview, perSession: item.rule.perSession, perAttendee: item.rule.perAttendee,
          policy: COACH_PAY_POLICY, sourceSessions: item.sourceSessions, finalizedBy: staffId,
        } });
        return this.publicItem({ ...item, settlement }).settlement!;
      }, { ...TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw conflict('SETTLEMENT_ALREADY_FINALIZED', '本月已確認，不可重複或覆寫');
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw conflict('PAYROLL_PREVIEW_CHANGED', '資料已異動，請重新預覽後確認');
      throw error;
    }
  }
}
