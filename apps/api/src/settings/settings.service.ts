import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { badRequest, notFound } from '../common/errors';
import { mergePrefs, readPrefs, type Prefs } from '../common/prefs';

export interface EffectiveSettings {
  timezone: string;
  bookingOpenDays: number;
  publishDays: number;
  cancelDeadlineHours: number;
}

export const DEFAULT_SETTINGS: EffectiveSettings = {
  timezone: 'Asia/Taipei',
  bookingOpenDays: 7,
  publishDays: 30,
  cancelDeadlineHours: 12,
};

/** Tenant-level settings with per-branch override (NULL in branch_settings = inherit). */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async effective(tenantId: string, branchId: string, tx?: Tx): Promise<EffectiveSettings> {
    const db = tx ?? this.prisma.db;
    const branch = await db.branch.findFirst({ where: { id: branchId, tenantId }, include: { settings: true } });
    if (!branch) throw notFound('BRANCH_NOT_FOUND');
    const t = await db.tenantSettings.findUnique({ where: { tenantId } });
    const b = branch.settings;
    return {
      timezone: branch.timezone ?? t?.timezone ?? DEFAULT_SETTINGS.timezone,
      bookingOpenDays: b?.bookingOpenDays ?? t?.bookingOpenDays ?? DEFAULT_SETTINGS.bookingOpenDays,
      publishDays: b?.publishDays ?? t?.publishDays ?? DEFAULT_SETTINGS.publishDays,
      cancelDeadlineHours: b?.cancelDeadlineHours ?? t?.cancelDeadlineHours ?? DEFAULT_SETTINGS.cancelDeadlineHours,
    };
  }

  /** 系統設定 (brand level) with defaults filled in. */
  async prefs(tenantId: string, tx?: Tx): Promise<Prefs> {
    const t = await (tx ?? this.prisma.db).tenantSettings.findUnique({ where: { tenantId }, select: { prefs: true } });
    return readPrefs(t?.prefs);
  }

  async updatePrefs(tenantId: string, body: unknown): Promise<Prefs> {
    const next = mergePrefs(await this.prefs(tenantId), body);
    await this.prisma.db.tenantSettings.upsert({ where: { tenantId }, create: { tenantId, prefs: next as object }, update: { prefs: next as object } });
    return next;
  }

  /** 會館資料 */
  async branchInfo(tenantId: string, branchId: string) {
    const b = await this.prisma.db.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true, name: true, address: true, phone: true, openHours: true, intro: true, timezone: true } });
    if (!b) throw notFound('BRANCH_NOT_FOUND');
    return b;
  }

  static parseBranchInfo(body: any) {
    const b = body ?? {};
    const out: { name?: string; address?: string | null; phone?: string | null; openHours?: string | null; intro?: string | null } = {};
    if (b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 40) throw badRequest('INVALID_INPUT', 'name must be 1..40 characters');
      out.name = b.name.trim();
    }
    const text = (k: 'address' | 'phone' | 'openHours' | 'intro', max: number) => {
      if (b[k] === undefined) return;
      const v = b[k] == null ? '' : String(b[k]).trim();
      if (v.length > max) throw badRequest('INVALID_INPUT', `${k} too long`);
      out[k] = v || null;
    };
    text('address', 120);
    text('phone', 30);
    text('openHours', 120);
    text('intro', 1000);
    return out;
  }

  async updateBranchInfo(tenantId: string, branchId: string, data: ReturnType<typeof SettingsService.parseBranchInfo>) {
    if (!(await this.prisma.db.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true } }))) throw notFound('BRANCH_NOT_FOUND');
    return this.prisma.db.branch.update({ where: { id: branchId, tenantId }, data, select: { id: true, name: true, address: true, phone: true, openHours: true, intro: true } });
  }

  /** 預約規則 page: what the branch uses, what it would inherit from the brand, and its own overrides (NULL = inherit). */
  async rules(tenantId: string, branchId: string) {
    const db = this.prisma.db;
    const [effective, t, b] = await Promise.all([
      this.effective(tenantId, branchId),
      db.tenantSettings.findUnique({ where: { tenantId } }),
      db.branchSettings.findFirst({ where: { tenantId, branchId } }),
    ]);
    const pick = (o: Partial<Record<RuleKey, number | null>> | null | undefined, fallback: Record<RuleKey, number | null>) =>
      Object.fromEntries(RULE_KEYS.map((k) => [k, o?.[k] ?? fallback[k]])) as Record<RuleKey, number | null>;
    return {
      effective,
      tenant: pick(t, DEFAULT_SETTINGS),
      branch: pick(b, { bookingOpenDays: null, publishDays: null, cancelDeadlineHours: null }),
    };
  }

  static parseRulesPatch(body: any): { patch: Partial<Record<RuleKey, number | null>>; applyToFuture: boolean } {
    const b = body ?? {};
    const patch: Partial<Record<RuleKey, number | null>> = {};
    for (const k of RULE_KEYS) {
      if (b[k] === undefined) continue;
      const [min, max] = RULE_RANGE[k];
      if (b[k] !== null && (!Number.isInteger(b[k]) || b[k] < min || b[k] > max)) throw badRequest('INVALID_INPUT', `${k} must be null or an integer ${min}..${max}`);
      patch[k] = b[k];
    }
    if (b.applyToFuture !== undefined && typeof b.applyToFuture !== 'boolean') throw badRequest('INVALID_INPUT', 'applyToFuture must be boolean');
    return { patch, applyToFuture: b.applyToFuture ?? false };
  }

  /**
   * Set the branch overrides. Sessions store their publish / booking-open instants when scheduled, so by
   * default only new sessions follow the change; `applyToFuture` also moves those instants on future
   * classes that haven't been published / opened yet (already visible or open classes stay as they are).
   */
  async updateBranchRules(tenantId: string, branchId: string, patch: Partial<Record<RuleKey, number | null>>, applyToFuture: boolean) {
    const db = this.prisma.db;
    return db.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true } });
      if (!branch) throw notFound('BRANCH_NOT_FOUND');
      await tx.branchSettings.upsert({
        where: { branchId, tenantId },
        create: { tenantId, branchId, ...patch },
        update: patch,
      });
      const s = await this.effective(tenantId, branchId, tx);
      if (s.publishDays < s.bookingOpenDays) throw badRequest('PUBLISH_BEFORE_OPEN', 'publishDays must be >= bookingOpenDays');
      let moved = 0;
      if (applyToFuture) {
        moved += await tx.$executeRaw`
          UPDATE "session" SET booking_open_at = start_at - make_interval(days => ${s.bookingOpenDays}::int)
          WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND status = 'NORMAL' AND booking_open_at > now()`;
        moved += await tx.$executeRaw`
          UPDATE "session" SET publish_at = start_at - make_interval(days => ${s.publishDays}::int)
          WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND status = 'NORMAL' AND publish_at > now()`;
      }
      return { effective: s, sessionsUpdated: moved };
    });
  }
}

type RuleKey = 'bookingOpenDays' | 'publishDays' | 'cancelDeadlineHours';
const RULE_KEYS: RuleKey[] = ['bookingOpenDays', 'publishDays', 'cancelDeadlineHours'];
const RULE_RANGE: Record<RuleKey, [number, number]> = { bookingOpenDays: [1, 60], publishDays: [1, 90], cancelDeadlineHours: [0, 168] };
