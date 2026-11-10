import { Injectable } from '@nestjs/common';
import { CouponKind, Prisma } from '@prisma/client';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { badRequest, conflict, notFound, UUID_RE } from '../common/errors';
import { requirePermission, staffCan } from '../common/permissions';

export type AudienceType = 'ALL' | 'ACTIVE_PLAN' | 'PLAN' | 'SESSION' | 'MEMBERS';
export interface Audience { type: AudienceType; ids?: string[]; reminderFor?: string }
const AUDIENCE_TYPES: AudienceType[] = ['ALL', 'ACTIVE_PLAN', 'PLAN', 'SESSION', 'MEMBERS'];
const CHANNELS = ['APP', 'EMAIL'];

const optDate = (v: unknown, k: string) => {
  if (v == null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw badRequest('INVALID_INPUT', `${k} must be ISO-8601`);
  return d;
};
const text = (v: unknown, k: string, min: number, max: number) => {
  if (typeof v !== 'string' || v.trim().length < min || v.trim().length > max) throw badRequest('INVALID_INPUT', `${k} must be ${min}..${max} characters`);
  return v.trim();
};

/**
 * 行銷與通知: 自訂通知 (delivered to the member App inbox when send_at passes), App 輪播廣告, 折扣碼.
 * Email is recorded as a channel but not sent yet (no mail provider in this slice).
 */
@Injectable()
export class MarketingService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- 通知 ----------

  async notifications(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [rows, canEdit, counts] = await Promise.all([
      db.notification.findMany({ where: { tenantId }, orderBy: { sendAt: 'desc' }, take: 100 }),
      staffCan(db, tenantId, staffId, 'marketing.manage'),
      db.notification.groupBy({ by: ['status'], where: { tenantId }, _count: { _all: true } }),
    ]);
    const reads = rows.length
      ? await db.memberNotification.groupBy({ by: ['notificationId'], where: { tenantId, notificationId: { in: rows.map((r) => r.id) }, readAt: { not: null } }, _count: { _all: true } })
      : [];
    const readBy = new Map(reads.map((r) => [r.notificationId, r._count._all]));
    return {
      canEdit,
      counts: Object.fromEntries(['SCHEDULED', 'SENT', 'CANCELLED'].map((k) => [k, counts.find((c) => c.status === k)?._count._all ?? 0])),
      notifications: rows.map((r) => ({ ...r, readCount: readBy.get(r.id) ?? 0, system: r.staffId === null })),
    };
  }

  static parseAudience(v: any): Audience {
    const a = v ?? {};
    if (!AUDIENCE_TYPES.includes(a.type)) throw badRequest('INVALID_INPUT', 'audience.type is not valid');
    const needsIds = a.type === 'PLAN' || a.type === 'SESSION' || a.type === 'MEMBERS';
    if (needsIds && (!Array.isArray(a.ids) || !a.ids.length || a.ids.length > 500 || !a.ids.every((x: unknown) => typeof x === 'string' && UUID_RE.test(x)))) {
      throw badRequest('INVALID_INPUT', 'audience.ids required');
    }
    return { type: a.type, ...(needsIds ? { ids: [...new Set(a.ids as string[])] } : {}) };
  }

  /** Member ids an audience reaches right now (active members only). */
  async resolveAudience(tenantId: string, a: Audience, tx?: Tx): Promise<string[]> {
    const db = tx ?? this.prisma.db;
    const active = { status: 'ACTIVE' as const };
    let where: Prisma.MemberWhereInput = { tenantId, ...active };
    if (a.type === 'ACTIVE_PLAN') where = { ...where, memberships: { some: { tenantId, status: 'ACTIVE' } } };
    if (a.type === 'PLAN') where = { ...where, memberships: { some: { tenantId, status: 'ACTIVE', passPlanId: { in: a.ids ?? [] } } } };
    if (a.type === 'SESSION') where = { ...where, bookings: { some: { tenantId, sessionId: { in: a.ids ?? [] }, status: { in: ['BOOKED', 'REDEEMED'] } } } };
    if (a.type === 'MEMBERS') where = { ...where, id: { in: a.ids ?? [] } };
    return (await db.member.findMany({ where, select: { id: true } })).map((m) => m.id);
  }

  async previewAudience(tenantId: string, body: any) {
    return { count: (await this.resolveAudience(tenantId, MarketingService.parseAudience(body?.audience ?? body))).length };
  }

  async createNotification(tenantId: string, staffId: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'marketing.manage');
    const b = body ?? {};
    const title = text(b.title, 'title', 1, 60);
    const msg = text(b.body, 'body', 1, 2000);
    const channels: string[] = Array.isArray(b.channels) && b.channels.length ? [...new Set(b.channels as string[])] : ['APP'];
    if (!channels.every((c) => CHANNELS.includes(c))) throw badRequest('INVALID_INPUT', 'channels must be APP and/or EMAIL');
    const audience = MarketingService.parseAudience(b.audience);
    const sendAt = optDate(b.sendAt, 'sendAt') ?? new Date();
    if (sendAt.getTime() > Date.now() + 366 * 86_400_000) throw badRequest('INVALID_INPUT', 'sendAt is too far ahead');
    const n = await db.notification.create({ data: { tenantId, title, body: msg, channels, audience: audience as object, sendAt, staffId } });
    return sendAt <= new Date() ? this.deliver(tenantId, n.id) : n;
  }

  /** Notifications the system sends by itself (停課、提醒…): delivered immediately. */
  async systemNotify(tenantId: string, title: string, body: string, audience: Audience) {
    const n = await this.prisma.db.notification.create({ data: { tenantId, title, body, channels: ['APP'], audience: audience as object, sendAt: new Date(), staffId: null } });
    return this.deliver(tenantId, n.id);
  }

  /** SCHEDULED → SENT, writing one inbox row per recipient. Safe to call twice: only the first flips the status. */
  async deliver(tenantId: string, notificationId: string) {
    const db = this.prisma.db;
    return db.$transaction(async (tx) => {
      const n = await tx.notification.findFirst({ where: { id: notificationId, tenantId } });
      if (!n) throw notFound('NOTIFICATION_NOT_FOUND');
      const ids = await this.resolveAudience(tenantId, n.audience as unknown as Audience, tx);
      const flipped = await tx.notification.updateMany({ where: { id: n.id, tenantId, status: 'SCHEDULED' }, data: { status: 'SENT', sentAt: new Date(), recipientCount: ids.length } });
      if (flipped.count === 0) return tx.notification.findFirstOrThrow({ where: { id: n.id, tenantId } });
      if (ids.length) await tx.memberNotification.createMany({ data: ids.map((memberId) => ({ tenantId, notificationId: n.id, memberId })), skipDuplicates: true });
      return tx.notification.findFirstOrThrow({ where: { id: n.id, tenantId } });
    });
  }

  async cancelNotification(tenantId: string, staffId: string, id: string) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'marketing.manage');
    const done = await db.notification.updateMany({ where: { id, tenantId, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });
    if (done.count === 0) {
      if (!(await db.notification.findFirst({ where: { id, tenantId }, select: { id: true } }))) throw notFound('NOTIFICATION_NOT_FOUND');
      throw conflict('NOTIFICATION_NOT_SCHEDULED');
    }
    return { id, status: 'CANCELLED' };
  }

  /** Member App inbox. */
  async inbox(tenantId: string, memberId: string) {
    const rows = await this.prisma.db.memberNotification.findMany({
      where: { tenantId, memberId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, readAt: true, createdAt: true, notification: { select: { title: true, body: true } } },
    });
    return { unread: rows.filter((r) => !r.readAt).length, items: rows.map((r) => ({ id: r.id, title: r.notification.title, body: r.notification.body, createdAt: r.createdAt, read: !!r.readAt })) };
  }

  async markRead(tenantId: string, memberId: string, id: string) {
    await this.prisma.db.memberNotification.updateMany({ where: { id, tenantId, memberId, readAt: null }, data: { readAt: new Date() } });
    return { id, read: true };
  }

  // ---------- 輪播廣告 ----------

  async banners(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [rows, canEdit] = await Promise.all([
      db.banner.findMany({ where: { tenantId }, orderBy: [{ active: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }] }),
      staffCan(db, tenantId, staffId, 'marketing.manage'),
    ]);
    return { canEdit, banners: rows };
  }

  /** What the member App shows now. */
  async liveBanners(tenantId: string) {
    const now = new Date();
    return this.prisma.db.banner.findMany({
      where: { tenantId, active: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      select: { id: true, title: true, subtitle: true, imageUrl: true, linkUrl: true },
    });
  }

  static parseBanner(body: any, partial = false) {
    const b = body ?? {};
    const out: Prisma.BannerUpdateInput = {};
    if (!partial || b.title !== undefined) out.title = text(b.title, 'title', 1, 40);
    if (b.subtitle !== undefined) out.subtitle = b.subtitle ? text(b.subtitle, 'subtitle', 0, 80) : null;
    for (const k of ['imageUrl', 'linkUrl'] as const) {
      if (b[k] === undefined) continue;
      const v = b[k] ? String(b[k]).trim() : '';
      if (v && !/^(https?:\/\/|\/)[^\s]{1,500}$/.test(v)) throw badRequest('INVALID_INPUT', `${k} must be an http(s) URL or a /path`);
      out[k] = v || null;
    }
    if (b.startsAt !== undefined) out.startsAt = optDate(b.startsAt, 'startsAt');
    if (b.endsAt !== undefined) out.endsAt = optDate(b.endsAt, 'endsAt');
    if (b.active !== undefined) { if (typeof b.active !== 'boolean') throw badRequest('INVALID_INPUT', 'active must be boolean'); out.active = b.active; }
    if (b.sortOrder !== undefined) { if (!Number.isInteger(b.sortOrder)) throw badRequest('INVALID_INPUT', 'sortOrder must be an integer'); out.sortOrder = b.sortOrder; }
    return out;
  }

  async createBanner(tenantId: string, staffId: string, body: any) {
    await requirePermission(this.prisma.db, tenantId, staffId, 'marketing.manage');
    return this.prisma.db.banner.create({ data: { ...(MarketingService.parseBanner(body) as Prisma.BannerCreateManyInput), tenantId } });
  }

  async updateBanner(tenantId: string, staffId: string, id: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'marketing.manage');
    if (!(await db.banner.findFirst({ where: { id, tenantId }, select: { id: true } }))) throw notFound('BANNER_NOT_FOUND');
    return db.banner.update({ where: { id, tenantId }, data: MarketingService.parseBanner(body, true) });
  }

  // ---------- 折扣碼 ----------

  async coupons(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [rows, stats, canEdit] = await Promise.all([
      db.coupon.findMany({ where: { tenantId }, orderBy: [{ active: 'desc' }, { createdAt: 'desc' }] }),
      db.sale.groupBy({ by: ['couponId'], where: { tenantId, couponId: { not: null } }, _count: { _all: true }, _sum: { couponDiscount: true, total: true } }),
      staffCan(db, tenantId, staffId, 'marketing.manage'),
    ]);
    const by = new Map(stats.map((x) => [x.couponId, x]));
    return {
      canEdit,
      coupons: rows.map((c) => {
        const st = by.get(c.id);
        // 折扣碼成效
        return { ...c, stats: { orders: st?._count._all ?? 0, discount: Number(st?._sum.couponDiscount ?? 0), revenue: Number(st?._sum.total ?? 0) } };
      }),
    };
  }

  static parseCoupon(body: any, partial = false) {
    const b = body ?? {};
    const out: Prisma.CouponUpdateInput = {};
    if (!partial || b.code !== undefined) {
      const code = typeof b.code === 'string' ? b.code.trim().toUpperCase() : '';
      if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw badRequest('INVALID_COUPON_CODE', 'code: 3..20 letters, digits, - or _');
      out.code = code;
    }
    if (!partial || b.name !== undefined) out.name = text(b.name, 'name', 1, 40);
    if (!partial || b.kind !== undefined) {
      if (b.kind !== 'PERCENT' && b.kind !== 'AMOUNT') throw badRequest('INVALID_INPUT', 'kind must be PERCENT or AMOUNT');
      out.kind = b.kind as CouponKind;
    }
    if (!partial || b.value !== undefined) {
      const max = (out.kind ?? b.kind) === 'PERCENT' ? 100 : 1_000_000;
      if (!Number.isInteger(b.value) || b.value < 1 || b.value > max) throw badRequest('INVALID_INPUT', `value must be 1..${max}`);
      out.value = b.value;
    }
    for (const k of ['minSpend', 'usageLimit'] as const) {
      if (b[k] === undefined) continue;
      if (b[k] !== null && (!Number.isInteger(b[k]) || b[k] < 1)) throw badRequest('INVALID_INPUT', `${k} must be a positive integer or null`);
      out[k] = b[k];
    }
    if (b.startsAt !== undefined) out.startsAt = optDate(b.startsAt, 'startsAt');
    if (b.endsAt !== undefined) out.endsAt = optDate(b.endsAt, 'endsAt');
    if (b.active !== undefined) { if (typeof b.active !== 'boolean') throw badRequest('INVALID_INPUT', 'active must be boolean'); out.active = b.active; }
    return out;
  }

  async createCoupon(tenantId: string, staffId: string, body: any) {
    await requirePermission(this.prisma.db, tenantId, staffId, 'marketing.manage');
    try {
      return await this.prisma.db.coupon.create({ data: { ...(MarketingService.parseCoupon(body) as Prisma.CouponCreateManyInput), tenantId } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('COUPON_CODE_TAKEN');
      throw e;
    }
  }

  async updateCoupon(tenantId: string, staffId: string, id: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'marketing.manage');
    const cur = await db.coupon.findFirst({ where: { id, tenantId } });
    if (!cur) throw notFound('COUPON_NOT_FOUND');
    const data = MarketingService.parseCoupon({ kind: cur.kind, ...body }, true);
    if (typeof data.usageLimit === 'number' && data.usageLimit < cur.usedCount) throw badRequest('INVALID_INPUT', 'usageLimit is below the times already used');
    try {
      return await db.coupon.update({ where: { id, tenantId }, data });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('COUPON_CODE_TAKEN');
      throw e;
    }
  }

  /**
   * Check a code against a subtotal and work out the discount. With `tx`, also consumes one use
   * (conditional UPDATE, so a usage limit can't be overrun by concurrent checkouts).
   */
  async applyCoupon(tenantId: string, rawCode: string, subtotal: number, tx?: Tx) {
    const db = tx ?? this.prisma.db;
    const code = rawCode.trim().toUpperCase();
    const c = await db.coupon.findFirst({ where: { tenantId, code } });
    const now = new Date();
    if (!c || !c.active) throw notFound('COUPON_NOT_FOUND');
    if ((c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt <= now)) throw conflict('COUPON_EXPIRED');
    if (c.minSpend && subtotal < c.minSpend) throw conflict('COUPON_MIN_SPEND', `需滿 NT$ ${c.minSpend}`);
    if (c.usageLimit !== null && c.usedCount >= c.usageLimit) throw conflict('COUPON_USED_UP');
    const discount = Math.min(subtotal, c.kind === 'PERCENT' ? Math.floor((subtotal * c.value) / 100) : c.value);
    if (tx) {
      const took = await tx.$executeRaw`
        UPDATE coupon SET used_count = used_count + 1
        WHERE id = ${c.id}::uuid AND tenant_id = ${tenantId}::uuid AND (usage_limit IS NULL OR used_count < usage_limit)`;
      if (took === 0) throw conflict('COUPON_USED_UP');
    }
    return { couponId: c.id, code: c.code, name: c.name, kind: c.kind, value: c.value, discount };
  }
}
