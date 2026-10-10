import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'node:crypto';
import { PrismaService, Tx, TX_OPTIONS } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { badRequest, conflict, notFound } from '../common/errors';
import { addDays, addMinutes, localDate, zonedInstant } from '../common/time';

/**
 * Pickup rules for 館內點餐 (pre-order, pick up at the counter).
 * 暫定: the same for every branch until café hours become branch settings.
 */
export const PICKUP = {
  firstPickup: '07:00',
  lastPickup: '21:30',
  slotMinutes: 15,
  /** kitchen lead time: earliest slot is at least this far away, and cancelling closes this long before pickup */
  prepMinutes: 15,
  /** today + tomorrow */
  days: 2,
} as const;
export const MAX_LINES = 20;
export const MAX_QTY = 20; // per line; also a CHECK constraint
const NOTE_MAX = 100;
/** PLACED / READY orders stay "upcoming" until this long after their pickup time. */
const UPCOMING_GRACE_MINUTES = 120;

export interface PlaceOrderInput {
  branchId: string;
  pickupAt: Date;
  items: { menuItemId: string; qty: number }[];
  note: string | null;
  idempotencyKey: string;
}

const ORDER_INCLUDE = {
  items: { select: { menuItemId: true, name: true, unitPrice: true, qty: true }, orderBy: { name: 'asc' } },
  branch: { select: { id: true, name: true } },
} satisfies Prisma.FoodOrderInclude;
type OrderRow = Prisma.FoodOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Pickup slots from now on, in the branch timezone. */
  static pickupSlots(now: Date, timeZone: string): Date[] {
    const earliest = addMinutes(now, PICKUP.prepMinutes);
    const [fh, fm] = PICKUP.firstPickup.split(':').map(Number);
    const [lh, lm] = PICKUP.lastPickup.split(':').map(Number);
    const out: Date[] = [];
    for (let d = 0; d < PICKUP.days; d++) {
      const date = localDate(addDays(now, d), timeZone);
      for (let m = fh * 60 + fm; m <= lh * 60 + lm; m += PICKUP.slotMinutes) {
        const hhmm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const at = zonedInstant(date, hhmm, timeZone);
        if (at >= earliest) out.push(at);
      }
    }
    return out;
  }

  /** Branch menu (sold-out items included, flagged) and the pickup slots open right now. */
  async menu(tenantId: string, branchId: string) {
    const tz = (await this.settings.effective(tenantId, branchId)).timezone;
    const items = await this.prisma.db.menuItem.findMany({
      where: { tenantId, branchId, active: true },
      select: { id: true, section: true, name: true, description: true, price: true, imageUrl: true, available: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return {
      items,
      pickup: { prepMinutes: PICKUP.prepMinutes, slots: OrdersService.pickupSlots(new Date(), tz) },
    };
  }

  /**
   * Place a pre-order. Prices come from the menu at order time and are snapshotted per line.
   * The unique (tenant_id, idempotency_key) index makes a retried / double-submitted request
   * return the first order instead of creating a second one.
   */
  async place(tenantId: string, memberId: string, input: PlaceOrderInput) {
    try {
      const order = await this.prisma.db.$transaction((tx) => this.placeInTx(tx, tenantId, memberId, input), TX_OPTIONS);
      return { order: this.view(order), replayed: false };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const existing = await this.prisma.db.foodOrder.findUnique({
          where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey }, tenantId },
          include: ORDER_INCLUDE,
        });
        if (existing) {
          if (existing.memberId !== memberId) throw conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency key was used for a different request');
          return { order: this.view(existing), replayed: true };
        }
      }
      throw e;
    }
  }

  private async placeInTx(tx: Tx, tenantId: string, memberId: string, input: PlaceOrderInput): Promise<OrderRow> {
    const now = new Date();
    const tz = (await this.settings.effective(tenantId, input.branchId, tx)).timezone;

    const member = await tx.member.findFirst({ where: { id: memberId, tenantId }, select: { status: true } });
    if (!member) throw notFound('MEMBER_NOT_FOUND');
    if (member.status !== 'ACTIVE') throw conflict('MEMBER_INACTIVE');

    if (!OrdersService.pickupSlots(now, tz).some((s) => s.getTime() === input.pickupAt.getTime())) {
      throw badRequest('INVALID_PICKUP_TIME', 'pickupAt is not an open pickup slot');
    }

    // Merge repeated lines for the same item.
    const qty = new Map<string, number>();
    for (const it of input.items) qty.set(it.menuItemId, (qty.get(it.menuItemId) ?? 0) + it.qty);
    if ([...qty.values()].some((q) => q > MAX_QTY)) throw badRequest('INVALID_INPUT', `qty must be 1..${MAX_QTY} per item`);

    const menu = await tx.menuItem.findMany({
      where: { tenantId, branchId: input.branchId, active: true, id: { in: [...qty.keys()] } },
      select: { id: true, name: true, price: true, available: true },
    });
    if (menu.length !== qty.size) throw notFound('MENU_ITEM_NOT_FOUND');
    const soldOut = menu.find((m) => !m.available);
    if (soldOut) throw conflict('MENU_ITEM_SOLD_OUT', `${soldOut.name} is sold out`);

    const lines = menu.map((m) => ({ tenantId, menuItemId: m.id, name: m.name, unitPrice: m.price, qty: qty.get(m.id)! }));
    const total = lines.reduce((sum, l) => sum.add(l.unitPrice.mul(l.qty)), new Prisma.Decimal(0));

    return tx.foodOrder.create({
      data: {
        tenantId,
        branchId: input.branchId,
        memberId,
        pickupAt: input.pickupAt,
        pickupCode: String(randomInt(0, 10_000)).padStart(4, '0'),
        total,
        note: input.note,
        idempotencyKey: input.idempotencyKey,
        items: { create: lines },
      },
      include: ORDER_INCLUDE,
    });
  }

  /** The member's orders: upcoming (still to pick up) and recent history. */
  async mine(tenantId: string, memberId: string) {
    const rows = await this.prisma.db.foodOrder.findMany({
      where: { tenantId, memberId },
      include: ORDER_INCLUDE,
      orderBy: { pickupAt: 'desc' },
      take: 50,
    });
    const cutoff = addMinutes(new Date(), -UPCOMING_GRACE_MINUTES);
    const isUpcoming = (o: OrderRow) => (o.status === 'PLACED' || o.status === 'READY') && o.pickupAt > cutoff;
    return {
      upcoming: rows.filter(isUpcoming).reverse().map((o) => this.view(o)),
      history: rows.filter((o) => !isUpcoming(o)).slice(0, 20).map((o) => this.view(o)),
    };
  }

  /** Member cancels a PLACED order until prepMinutes before pickup. */
  async cancelByMember(tenantId: string, memberId: string, orderId: string) {
    const o = await this.prisma.db.foodOrder.findFirst({ where: { id: orderId, tenantId, memberId }, select: { status: true, pickupAt: true } });
    if (!o) throw notFound('ORDER_NOT_FOUND');
    if (o.status !== 'PLACED') throw conflict('ORDER_NOT_CANCELLABLE');
    const now = new Date();
    if (now >= addMinutes(o.pickupAt, -PICKUP.prepMinutes)) throw conflict('ORDER_CANCEL_DEADLINE_PASSED');
    const r = await this.prisma.db.foodOrder.updateMany({
      where: { id: orderId, tenantId, memberId, status: 'PLACED' },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    if (r.count === 0) throw conflict('ORDER_NOT_CANCELLABLE');
    return this.get(tenantId, orderId);
  }

  // ---------- counter (staff) ----------

  /** Orders to pick up on a local date (default today) at a branch, earliest first. */
  async listForCounter(tenantId: string, branchId: string, date?: string) {
    const tz = (await this.settings.effective(tenantId, branchId)).timezone;
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest('INVALID_INPUT', 'date must be YYYY-MM-DD');
    const day = date ?? localDate(new Date(), tz);
    const from = zonedInstant(day, '00:00', tz);
    const rows = await this.prisma.db.foodOrder.findMany({
      where: { tenantId, branchId, pickupAt: { gte: from, lt: addDays(from, 1) } },
      include: { ...ORDER_INCLUDE, member: { select: { name: true, phone: true } } },
      orderBy: { pickupAt: 'asc' },
    });
    return rows.map((o) => ({ ...this.view(o), member: o.member }));
  }

  /** 製作完成 PLACED → READY */
  markReady(tenantId: string, orderId: string) {
    return this.transition(tenantId, orderId, ['PLACED'], { status: 'READY' });
  }

  /** 取餐（櫃台收款） PLACED / READY → PICKED_UP */
  markPickedUp(tenantId: string, orderId: string) {
    return this.transition(tenantId, orderId, ['PLACED', 'READY'], { status: 'PICKED_UP', pickedUpAt: new Date() });
  }

  private async transition(tenantId: string, orderId: string, from: ('PLACED' | 'READY')[], data: Prisma.FoodOrderUpdateManyMutationInput) {
    const r = await this.prisma.db.foodOrder.updateMany({ where: { id: orderId, tenantId, status: { in: from } }, data });
    if (r.count === 0) {
      const exists = await this.prisma.db.foodOrder.findFirst({ where: { id: orderId, tenantId }, select: { id: true } });
      throw exists ? conflict('ORDER_STATUS_CONFLICT') : notFound('ORDER_NOT_FOUND');
    }
    return this.get(tenantId, orderId);
  }

  private async get(tenantId: string, orderId: string) {
    const o = await this.prisma.db.foodOrder.findFirst({ where: { id: orderId, tenantId }, include: ORDER_INCLUDE });
    if (!o) throw notFound('ORDER_NOT_FOUND');
    return this.view(o);
  }

  private view(o: OrderRow) {
    return {
      id: o.id,
      status: o.status,
      pickupAt: o.pickupAt,
      pickupCode: o.pickupCode,
      total: o.total,
      note: o.note,
      createdAt: o.createdAt,
      cancellable: o.status === 'PLACED' && new Date() < addMinutes(o.pickupAt, -PICKUP.prepMinutes),
      branch: o.branch,
      items: o.items,
    };
  }

  static parsePlaceInput(body: any, headerKey?: string): PlaceOrderInput {
    const b = body ?? {};
    const idempotencyKey = (headerKey ?? b.idempotencyKey) as unknown;
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header (8–128 chars) is required');
    }
    const pickupAt = new Date(b.pickupAt);
    if (typeof b.pickupAt !== 'string' || Number.isNaN(pickupAt.getTime())) throw badRequest('INVALID_INPUT', 'pickupAt must be ISO-8601');
    if (!Array.isArray(b.items) || b.items.length === 0 || b.items.length > MAX_LINES) {
      throw badRequest('INVALID_INPUT', `items must have 1..${MAX_LINES} lines`);
    }
    const items = b.items.map((it: any) => {
      if (!Number.isInteger(it?.qty) || it.qty < 1 || it.qty > MAX_QTY) throw badRequest('INVALID_INPUT', `qty must be 1..${MAX_QTY}`);
      return { menuItemId: it.menuItemId, qty: it.qty };
    });
    if (b.note !== undefined && b.note !== null && (typeof b.note !== 'string' || b.note.length > NOTE_MAX)) {
      throw badRequest('INVALID_INPUT', `note must be a string of at most ${NOTE_MAX} chars`);
    }
    const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null;
    return { branchId: b.branchId, pickupAt, items, note, idempotencyKey };
  }
}
