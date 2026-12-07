import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PaymentMethod, Prisma, SaleItemKind } from '@prisma/client';
import { PrismaService, TX_OPTIONS } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { MarketingService } from '../marketing/marketing.service';
import { badRequest, conflict, notFound, UUID_RE } from '../common/errors';
import { requirePermission, requireStaffBranch, staffCan } from '../common/permissions';
import { addDays, isYmd, localDate, zonedInstant } from '../common/time';

export interface CheckoutInput {
  branchId: string;
  memberId: string | null;
  items: { kind: SaleItemKind; refId: string; qty: number }[];
  discount: number;
  paymentMethod: PaymentMethod;
  note: string | null;
  idempotencyKey: string;
  /** 折扣碼 */
  couponCode: string | null;
}

const METHODS: PaymentMethod[] = ['CASH', 'CARD', 'TRANSFER', 'OTHER'];
const KINDS: SaleItemKind[] = ['PRODUCT', 'TICKET_PLAN', 'PASS_PLAN'];
const D = (n: Prisma.Decimal | number | string) => new Prisma.Decimal(n);

/** YYYY-MM-DD as a Prisma @db.Date value */
const asDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
function addMonthsYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d - 1)).toISOString().slice(0, 10); // contract of N months ends the day before
}
const endOfMonthYmd = (ymd: string) => {
  const [y, m] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/**
 * 銷售・POS. One checkout sells counter goods, 儲值方案 (creates a wallet with the credits, revenue
 * recognised per credit on redemption) and 月費方案 (creates an ACTIVE membership, first month paid, signed
 * on the plan's current contract). Prices always come from the server; payment is recorded by hand.
 */
@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly marketing: MarketingService,
  ) {}

  async catalog(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [categories, products, ticketPlans, passPlans, canManage] = await Promise.all([
      db.productCategory.findMany({ where: { tenantId }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true } }),
      db.product.findMany({ where: { tenantId }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }], select: { id: true, name: true, price: true, active: true, categoryId: true } }),
      db.ticketPlan.findMany({
        where: { tenantId, active: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, credits: true, price: true, validDays: true, ticketType: { select: { name: true, category: { select: { name: true } } } } },
      }),
      db.passPlan.findMany({ where: { tenantId, active: true }, orderBy: { code: 'asc' }, select: { id: true, name: true, monthlyPrice: true, contractMonths: true, billingMode: true } }),
      staffCan(db, tenantId, staffId, 'products.manage'),
    ]);
    return { canManage, categories, products, ticketPlans, passPlans };
  }

  // ---------- 商品設定 ----------

  static parseProduct(body: any, partial = false): { name?: string; price?: number; categoryId?: string | null; active?: boolean } {
    const b = body ?? {};
    const out: { name?: string; price?: number; categoryId?: string | null; active?: boolean } = {};
    if (!partial || b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 40) throw badRequest('INVALID_INPUT', 'name must be 1..40 characters');
      out.name = b.name.trim();
    }
    if (!partial || b.price !== undefined) {
      if (typeof b.price !== 'number' || !Number.isFinite(b.price) || b.price < 0 || b.price > 1_000_000) throw badRequest('INVALID_INPUT', 'price must be 0..1,000,000');
      out.price = Math.round(b.price);
    }
    if (b.categoryId !== undefined) {
      if (b.categoryId !== null && (typeof b.categoryId !== 'string' || !UUID_RE.test(b.categoryId))) throw badRequest('INVALID_INPUT', 'categoryId must be a UUID or null');
      out.categoryId = b.categoryId;
    }
    if (b.active !== undefined) {
      if (typeof b.active !== 'boolean') throw badRequest('INVALID_INPUT', 'active must be boolean');
      out.active = b.active;
    }
    return out;
  }

  private async assertCategory(tenantId: string, categoryId: string | null | undefined) {
    if (categoryId && !(await this.prisma.db.productCategory.findFirst({ where: { id: categoryId, tenantId }, select: { id: true } }))) throw notFound('CATEGORY_NOT_FOUND');
  }

  async createProduct(tenantId: string, staffId: string, input: ReturnType<typeof PosService.parseProduct>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'products.manage');
    await this.assertCategory(tenantId, input.categoryId);
    return db.product.create({ data: { tenantId, name: input.name!, price: input.price!, categoryId: input.categoryId ?? null, active: input.active ?? true } });
  }

  async updateProduct(tenantId: string, staffId: string, id: string, input: ReturnType<typeof PosService.parseProduct>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'products.manage');
    if (!(await db.product.findFirst({ where: { id, tenantId }, select: { id: true } }))) throw notFound('PRODUCT_NOT_FOUND');
    await this.assertCategory(tenantId, input.categoryId);
    return db.product.update({ where: { id, tenantId }, data: input });
  }

  async createProductCategory(tenantId: string, staffId: string, body: any) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'products.manage');
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 20) throw badRequest('INVALID_INPUT', 'name must be 1..20 characters');
    try {
      return await db.productCategory.create({ data: { tenantId, name }, select: { id: true, name: true } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('CATEGORY_NAME_TAKEN');
      throw e;
    }
  }

  // ---------- 結帳 ----------

  static parseCheckout(body: any, key?: string): CheckoutInput {
    const b = body ?? {};
    if (typeof key !== 'string' || key.length < 8 || key.length > 128) throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header (8–128 chars) is required');
    if (typeof b.branchId !== 'string' || !UUID_RE.test(b.branchId)) throw badRequest('INVALID_INPUT', 'branchId must be a UUID');
    if (b.memberId != null && (typeof b.memberId !== 'string' || !UUID_RE.test(b.memberId))) throw badRequest('INVALID_INPUT', 'memberId must be a UUID');
    if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 30) throw badRequest('EMPTY_CART', 'add 1..30 items');
    const items = b.items.map((it: any) => {
      if (!KINDS.includes(it?.kind) || typeof it.refId !== 'string' || !UUID_RE.test(it.refId) || !Number.isInteger(it.qty) || it.qty < 1 || it.qty > 99) {
        throw badRequest('INVALID_INPUT', 'each item needs kind, refId and qty 1..99');
      }
      return { kind: it.kind as SaleItemKind, refId: it.refId as string, qty: it.qty as number };
    });
    const discount = b.discount ?? 0;
    if (typeof discount !== 'number' || !Number.isFinite(discount) || discount < 0) throw badRequest('INVALID_INPUT', 'discount must be >= 0');
    if (!METHODS.includes(b.paymentMethod)) throw badRequest('INVALID_INPUT', 'paymentMethod must be CASH, CARD, TRANSFER or OTHER');
    const note = b.note == null ? null : String(b.note).trim().slice(0, 200) || null;
    const couponCode = b.couponCode ? String(b.couponCode).trim().slice(0, 20) || null : null;
    return { branchId: b.branchId, memberId: b.memberId ?? null, items, discount: Math.round(discount), paymentMethod: b.paymentMethod, note, idempotencyKey: key, couponCode };
  }

  async checkout(tenantId: string, staffId: string, input: CheckoutInput) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'pos.sell');
    await requireStaffBranch(db, tenantId, staffId, input.branchId);
    const replay = await db.sale.findFirst({ where: { tenantId, idempotencyKey: input.idempotencyKey }, include: { items: true } });
    if (replay) return { sale: replay, replayed: true };

    const needsMember = input.items.some((i) => i.kind !== 'PRODUCT');
    let memberName: string | null = null;
    if (input.memberId) {
      const m = await db.member.findFirst({ where: { id: input.memberId, tenantId }, select: { name: true, status: true } });
      if (!m) throw notFound('MEMBER_NOT_FOUND');
      memberName = m.name;
    } else if (needsMember) throw badRequest('MEMBER_REQUIRED', '儲值方案與月費方案需要指定會員');
    if (input.items.filter((i) => i.kind === 'PASS_PLAN').reduce((n, i) => n + i.qty, 0) > 1) throw badRequest('ONE_PASS_PLAN', 'one monthly plan per checkout');

    const tz = (await this.settings.effective(tenantId, input.branchId)).timezone;
    const today = localDate(new Date(), tz);
    try {
      return await db.$transaction(async (tx) => {
        const lines: Prisma.SaleItemCreateManyInput[] = [];
        const saleId = randomUUID();
        let subtotal = D(0);
        for (const it of input.items) {
          if (it.kind === 'PRODUCT') {
            const p = await tx.product.findFirst({ where: { id: it.refId, tenantId, active: true } });
            if (!p) throw notFound('PRODUCT_NOT_FOUND');
            lines.push({ tenantId, saleId, kind: it.kind, refId: p.id, name: p.name, unitPrice: p.price, qty: it.qty });
            subtotal = subtotal.add(p.price.mul(it.qty));
          } else if (it.kind === 'TICKET_PLAN') {
            const tp = await tx.ticketPlan.findFirst({ where: { id: it.refId, tenantId, active: true } });
            if (!tp) throw notFound('TICKET_PLAN_NOT_FOUND');
            if (tp.price === null) throw conflict('PRICE_NOT_SET', `${tp.name} 尚未設定價格`);
            const wallet = await tx.memberWallet.create({
              data: {
                tenantId, memberId: input.memberId!, ticketTypeId: tp.ticketTypeId, ticketPlanId: tp.id,
                balance: tp.credits * it.qty,
                unitValue: tp.price.div(tp.credits).toDecimalPlaces(2),
                expiresAt: zonedInstant(localDate(addDays(new Date(), tp.validDays), tz), '23:59', tz),
              },
            });
            await tx.walletTransaction.create({ data: { tenantId, walletId: wallet.id, delta: wallet.balance, reason: 'PURCHASE' } });
            lines.push({ tenantId, saleId, kind: it.kind, refId: tp.id, name: tp.name, unitPrice: tp.price, qty: it.qty, walletId: wallet.id });
            subtotal = subtotal.add(tp.price.mul(it.qty));
          } else {
            const pp = await tx.passPlan.findFirst({ where: { id: it.refId, tenantId, active: true } });
            if (!pp) throw notFound('PASS_PLAN_NOT_FOUND');
            if (pp.monthlyPrice === null) throw conflict('PRICE_NOT_SET', `${pp.name} 尚未設定價格`);
            const open = await tx.membership.findFirst({ where: { tenantId, memberId: input.memberId!, passPlanId: pp.id, status: { in: ['ACTIVE', 'PAUSED'] } }, select: { id: true } });
            if (open) throw conflict('ALREADY_HAS_PLAN', '會員已有這個方案的有效會籍');
            const contract = await tx.contractVersion.findFirst({ where: { tenantId, passPlanId: pp.id }, orderBy: { version: 'desc' }, select: { id: true } });
            const ms = await tx.membership.create({
              data: {
                tenantId, memberId: input.memberId!, passPlanId: pp.id, status: 'ACTIVE', billingMode: pp.billingMode,
                contractStart: asDate(today),
                contractEnd: pp.contractMonths ? asDate(addMonthsYmd(today, pp.contractMonths)) : null,
                paidThrough: asDate(endOfMonthYmd(today)), // first month paid at the counter
                contractVersionId: contract?.id ?? null,
                contractSignedAt: contract ? new Date() : null,
              },
            });
            lines.push({ tenantId, saleId, kind: it.kind, refId: pp.id, name: `${pp.name}（首月）`, unitPrice: pp.monthlyPrice, qty: 1, membershipId: ms.id });
            subtotal = subtotal.add(pp.monthlyPrice);
          }
        }
        // 折扣碼 first (consumes one use inside this transaction), then the manual discount on top
        const coupon = input.couponCode ? await this.marketing.applyCoupon(tenantId, input.couponCode, Number(subtotal), tx) : null;
        const couponDiscount = D(coupon?.discount ?? 0);
        const discount = D(input.discount).add(couponDiscount);
        if (discount.gt(subtotal)) throw badRequest('DISCOUNT_TOO_LARGE', 'discount exceeds the subtotal');
        await tx.sale.create({
          data: {
            id: saleId, tenantId, branchId: input.branchId, memberId: input.memberId, staffId,
            subtotal, discount, total: subtotal.sub(discount), paymentMethod: input.paymentMethod, note: input.note, idempotencyKey: input.idempotencyKey,
            couponId: coupon?.couponId ?? null, couponDiscount,
          },
        });
        await tx.saleItem.createMany({ data: lines });
        const sale = await tx.sale.findFirstOrThrow({ where: { id: saleId, tenantId }, include: { items: true } });
        return { sale: { ...sale, memberName }, replayed: false };
      }, TX_OPTIONS);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const won = await db.sale.findFirst({ where: { tenantId, idempotencyKey: input.idempotencyKey }, include: { items: true } });
        if (won) return { sale: won, replayed: true };
      }
      throw e;
    }
  }

  /** 銷售紀錄／日結: a local day's sales at a branch with totals per payment method. */
  async daySales(tenantId: string, staffId: string, branchId: string, date?: string) {
    const db = this.prisma.db;
    await requireStaffBranch(db, tenantId, staffId, branchId);
    const tz = (await this.settings.effective(tenantId, branchId)).timezone;
    const day = date ?? localDate(new Date(), tz);
    if (!isYmd(day)) throw badRequest('INVALID_INPUT', 'date must be YYYY-MM-DD');
    const lo = zonedInstant(day, '00:00', tz);
    const canView = await staffCan(db, tenantId, staffId, 'sales.view');
    const rows = await db.sale.findMany({
      where: { tenantId, branchId, createdAt: { gte: lo, lt: addDays(lo, 1) }, ...(canView ? {} : { staffId }) },
      orderBy: { createdAt: 'desc' },
      include: { items: true, member: { select: { id: true, name: true, phone: true } } },
    });
    const staffNames = new Map(
      (await db.staff.findMany({ where: { tenantId, id: { in: [...new Set(rows.map((r) => r.staffId))] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]),
    );
    const byMethod = Object.fromEntries(METHODS.map((m) => [m, 0]));
    for (const r of rows) byMethod[r.paymentMethod] += Number(r.total);
    return {
      date: day,
      onlyMine: !canView,
      count: rows.length,
      total: rows.reduce((n, r) => n + Number(r.total), 0),
      byMethod,
      sales: rows.map((r) => ({ ...r, staffName: staffNames.get(r.staffId) ?? '' })),
    };
  }
}
