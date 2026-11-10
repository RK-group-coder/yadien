import { Injectable } from '@nestjs/common';
import { Booking, Prisma } from '@prisma/client';
import { PrismaService, Tx, TX_OPTIONS } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { VisitsService } from '../visits/visits.service';
import { conflict, notFound, paymentRequired, badRequest } from '../common/errors';
import { addHours, dateOnly, localDate, quotaPeriod } from '../common/time';
import { bookingClosesAt } from '../common/prefs';

/** A redemption from this long before class until it ends counts as the member entering the branch. */
const CLASS_ENTRY_WINDOW_MS = 2 * 3_600_000;

export interface BookInput {
  sessionId: string;
  idempotencyKey: string;
  paymentSource: 'WALLET' | 'MEMBERSHIP';
  walletId?: string;
  membershipId?: string;
}

export interface BookResult {
  booking: Booking;
  /** true when this request replayed an earlier one with the same idempotency key. */
  replayed: boolean;
}

interface CreditRef {
  tenantId: string;
  walletId: string | null;
  membershipUsageId: string | null;
  bookingId: string;
}

@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly visits: VisitsService,
  ) {}

  /**
   * Book one seat, paying exactly one credit, in ONE transaction:
   *   1. validate session visibility / booking window / member status
   *   2. INSERT booking — the unique (tenant_id, idempotency_key) index makes concurrent
   *      duplicates block and then fail, so a double click can never charge twice
   *   3. take a seat with a conditional UPDATE (booked_count < capacity) — the row lock
   *      serialises the rush and the predicate is re-checked after each waiter wakes up
   *   4. deduct one credit with a conditional UPDATE (wallet balance > 0 and not expired)
   *      or consume one unit of the membership's monthly quota (used < quota)
   * Any failure throws and rolls the whole thing back (seat and credit included).
   */
  async book(tenantId: string, memberId: string, input: BookInput): Promise<BookResult> {
    try {
      const booking = await this.prisma.db.$transaction(
        (tx) => this.bookInTx(tx, tenantId, memberId, input),
        { ...TX_OPTIONS, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
      return { booking, replayed: false };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Either the idempotency key already exists (replay) or the member already holds
        // a live booking for this session under a different key.
        const existing = await this.prisma.db.booking.findUnique({
          where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey }, tenantId },
        });
        if (existing) {
          if (existing.memberId !== memberId || existing.sessionId !== input.sessionId) {
            throw conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency key was used for a different request');
          }
          return { booking: existing, replayed: true };
        }
        throw conflict('ALREADY_BOOKED', 'Member already has a booking for this session');
      }
      throw e;
    }
  }

  private async bookInTx(tx: Tx, tenantId: string, memberId: string, input: BookInput): Promise<Booking> {
    const now = new Date();
    const session = await tx.session.findFirst({
      where: { id: input.sessionId, tenantId },
      include: { course: { select: { categoryId: true } } },
    });
    // Unpublished sessions are invisible: same answer as "does not exist".
    if (!session || session.publishAt > now) throw notFound('SESSION_NOT_FOUND');
    if (session.status !== 'NORMAL') throw conflict('SESSION_CANCELLED');
    if (now < session.bookingOpenAt) throw conflict('BOOKING_NOT_OPEN', `Booking opens at ${session.bookingOpenAt.toISOString()}`);
    // 最晚自行預約時間 (系統設定): until start (default), until the class ends, or N minutes before start
    const prefs = await this.settings.prefs(tenantId, tx);
    if (now >= bookingClosesAt(prefs, session.startAt, session.minutes)) {
      throw conflict(prefs.bookingCutoff.mode === 'START' ? 'SESSION_STARTED' : 'BOOKING_CLOSED');
    }

    const member = await tx.member.findFirst({ where: { id: memberId, tenantId }, select: { status: true } });
    if (!member) throw notFound('MEMBER_NOT_FOUND');
    if (member.status !== 'ACTIVE') throw conflict('MEMBER_INACTIVE');

    const isWallet = input.paymentSource === 'WALLET';

    // (2) Claim the idempotency key first. A concurrent request with the same key blocks
    // here until we commit/rollback, then gets P2002 (handled in book()).
    const booking = await tx.booking.create({
      data: {
        tenantId,
        branchId: session.branchId,
        sessionId: session.id,
        memberId,
        paymentSource: input.paymentSource,
        walletId: isWallet ? input.walletId! : null,
        membershipId: isWallet ? null : input.membershipId!,
        idempotencyKey: input.idempotencyKey,
      },
    });

    // (3) Atomically take a seat.
    const seat = await tx.$queryRaw<{ booked_count: number }[]>`
      UPDATE "session" SET booked_count = booked_count + 1
      WHERE id = ${session.id}::uuid AND tenant_id = ${tenantId}::uuid
        AND status = 'NORMAL' AND booked_count < capacity
      RETURNING booked_count`;
    if (seat.length === 0) {
      // Re-read under the lock we just waited for, to report the precise reason.
      const s = await tx.session.findFirst({ where: { id: session.id, tenantId }, select: { status: true } });
      throw conflict(s?.status === 'CANCELLED' ? 'SESSION_CANCELLED' : 'SESSION_FULL');
    }

    // (4) Pay exactly one credit.
    if (isWallet) {
      const w = await tx.$queryRaw<{ id: string }[]>`
        UPDATE member_wallet w SET balance = w.balance - 1
        FROM ticket_type t
        WHERE w.id = ${input.walletId}::uuid AND w.tenant_id = ${tenantId}::uuid AND w.member_id = ${memberId}::uuid
          AND w.balance > 0 AND w.expires_at > now() AND w.expires_at >= ${session.startAt}
          AND t.id = w.ticket_type_id AND t.tenant_id = w.tenant_id
          AND (t.course_category_id IS NULL OR t.course_category_id = ${session.course.categoryId}::uuid)
        RETURNING w.id`;
      if (w.length === 0) throw paymentRequired('INSUFFICIENT_CREDIT', 'Wallet empty, expired, not yours, or not valid for this course');
      await tx.walletTransaction.create({
        data: { tenantId, walletId: input.walletId!, bookingId: booking.id, delta: -1, reason: 'BOOK' },
      });
      return booking;
    }

    const tz = (await this.settings.effective(tenantId, session.branchId, tx)).timezone;
    const usageId = await this.consumeMembershipQuota(tx, {
      tenantId,
      memberId,
      membershipId: input.membershipId!,
      categoryId: session.course.categoryId,
      startAt: session.startAt,
      tz,
    });
    if (usageId) {
      return tx.booking.update({ where: { id: booking.id, tenantId }, data: { membershipUsageId: usageId } });
    }
    return booking;
  }

  /**
   * Membership path. Requires an ACTIVE membership whose contract covers the class date and
   * whose current month is paid (paid_through >= class date). Sources are tried in order:
   * base plan entitlement, then active add-ons for the category. An unlimited source
   * (per_month NULL) passes without decrementing. Returns the membership_usage id consumed,
   * or null for unlimited.
   */
  private async consumeMembershipQuota(
    tx: Tx,
    p: { tenantId: string; memberId: string; membershipId: string; categoryId: string; startAt: Date; tz: string },
  ): Promise<string | null> {
    const m = await tx.membership.findFirst({
      where: { id: p.membershipId, tenantId: p.tenantId, memberId: p.memberId },
      include: {
        passPlan: { include: { entitlements: { where: { categoryId: p.categoryId, tenantId: p.tenantId } } } },
        addons: { where: { tenantId: p.tenantId }, include: { planAddon: true } },
      },
    });
    if (!m) throw notFound('MEMBERSHIP_NOT_FOUND');
    if (m.status !== 'ACTIVE') throw conflict('MEMBERSHIP_INACTIVE');

    const day = localDate(p.startAt, p.tz);
    if (dateOnly(m.contractStart) > day || (m.contractEnd && dateOnly(m.contractEnd) < day)) {
      throw conflict('MEMBERSHIP_NOT_IN_CONTRACT');
    }
    if (!m.paidThrough || dateOnly(m.paidThrough) < day) {
      throw paymentRequired('MEMBERSHIP_UNPAID', 'Membership is not paid for the month of this class');
    }

    const sources: { key: string; perMonth: number | null }[] = [];
    for (const e of m.passPlan.entitlements) sources.push({ key: 'base', perMonth: e.perMonth });
    for (const a of m.addons) {
      const active = dateOnly(a.startDate) <= day && (!a.endDate || dateOnly(a.endDate) >= day);
      if (active && a.planAddon.categoryId === p.categoryId) sources.push({ key: a.id, perMonth: a.planAddon.perMonth });
    }
    if (sources.length === 0) throw conflict('NO_ENTITLEMENT', 'Membership does not cover this course category');

    const period = quotaPeriod(p.startAt, p.tz);
    for (const s of sources) {
      if (s.perMonth === null) return null; // unlimited: status/paid checks above still applied
      await tx.$executeRaw`
        INSERT INTO membership_usage (id, tenant_id, membership_id, course_category_id, period, source_key, quota, used)
        VALUES (gen_random_uuid(), ${p.tenantId}::uuid, ${m.id}::uuid, ${p.categoryId}::uuid, ${period}, ${s.key}, ${s.perMonth}, 0)
        ON CONFLICT (membership_id, course_category_id, period, source_key) DO NOTHING`;
      const row = await tx.$queryRaw<{ id: string }[]>`
        UPDATE membership_usage SET used = used + 1
        WHERE tenant_id = ${p.tenantId}::uuid AND membership_id = ${m.id}::uuid
          AND course_category_id = ${p.categoryId}::uuid AND period = ${period} AND source_key = ${s.key}
          AND used < quota
        RETURNING id`;
      if (row.length) return row[0].id;
    }
    throw conflict('QUOTA_EXHAUSTED', `Monthly quota for this category is used up (${period})`);
  }

  /** Member cancels their own booking. Allowed until `cancel_deadline_hours` before start. */
  async cancelByMember(tenantId: string, memberId: string, bookingId: string): Promise<Booking> {
    return this.cancelBooking(tenantId, bookingId, { memberId, reason: 'MEMBER_CANCELLED' });
  }

  /** 後台取消預約: no cancel deadline (the counter decides), credit refunded as usual. */
  async cancelByStaff(tenantId: string, bookingId: string): Promise<Booking> {
    return this.cancelBooking(tenantId, bookingId, { reason: 'STAFF_CANCELLED', bypassDeadline: true });
  }

  private async cancelBooking(tenantId: string, bookingId: string, o: { memberId?: string; reason: string; bypassDeadline?: boolean }): Promise<Booking> {
    return this.prisma.db.$transaction(async (tx) => {
      const b = await tx.booking.findFirst({
        where: { id: bookingId, tenantId, ...(o.memberId ? { memberId: o.memberId } : {}) },
        include: { session: { select: { startAt: true, branchId: true } } },
      });
      if (!b) throw notFound('BOOKING_NOT_FOUND');
      if (b.status === 'CANCELLED') return b; // idempotent
      if (b.status !== 'BOOKED') throw conflict('NOT_CANCELLABLE');

      const { cancelDeadlineHours } = await this.settings.effective(tenantId, b.session.branchId, tx);
      if (!o.bypassDeadline && new Date() > addHours(b.session.startAt, -cancelDeadlineHours)) {
        throw conflict('CANCEL_DEADLINE_PASSED', `Cancellation closes ${cancelDeadlineHours}h before start`);
      }

      // Conditional transition guards against a concurrent cancel refunding twice.
      const flipped = await tx.booking.updateMany({
        where: { id: b.id, tenantId, status: 'BOOKED' },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: o.reason },
      });
      if (flipped.count === 0) {
        return (await tx.booking.findFirst({ where: { id: b.id, tenantId } }))!;
      }
      await tx.$executeRaw`
        UPDATE "session" SET booked_count = booked_count - 1
        WHERE id = ${b.sessionId}::uuid AND tenant_id = ${tenantId}::uuid AND booked_count > 0`;
      await this.refundCredit(tx, { tenantId, bookingId: b.id, walletId: b.walletId, membershipUsageId: b.membershipUsageId });
      return (await tx.booking.findFirst({ where: { id: b.id, tenantId } }))!;
    }, TX_OPTIONS);
  }

  /** 停課: staff cancels the whole session; every live booking is cancelled and refunded. */
  async cancelSession(tenantId: string, sessionId: string, reason: 'STAFF' | 'AUTO_MIN_SIZE' = 'STAFF'): Promise<{ sessionId: string; refunded: number }> {
    return this.prisma.db.$transaction(async (tx) => {
      // Locks the session row: in-flight bookers finish first, later ones see CANCELLED.
      const s = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "session" SET status = 'CANCELLED', cancelled_at = now(), booked_count = 0, cancel_reason = ${reason}
        WHERE id = ${sessionId}::uuid AND tenant_id = ${tenantId}::uuid AND status = 'NORMAL'
        RETURNING id`;
      if (s.length === 0) {
        const exists = await tx.session.findFirst({ where: { id: sessionId, tenantId }, select: { id: true } });
        if (!exists) throw notFound('SESSION_NOT_FOUND');
        throw conflict('SESSION_ALREADY_CANCELLED');
      }
      const cancelled = await tx.$queryRaw<{ id: string; wallet_id: string | null; membership_usage_id: string | null }[]>`
        UPDATE booking SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'SESSION_CANCELLED'
        WHERE session_id = ${sessionId}::uuid AND tenant_id = ${tenantId}::uuid AND status = 'BOOKED'
        RETURNING id, wallet_id, membership_usage_id`;
      for (const c of cancelled) {
        await this.refundCredit(tx, { tenantId, bookingId: c.id, walletId: c.wallet_id, membershipUsageId: c.membership_usage_id });
      }
      return { sessionId, refunded: cancelled.length };
    }, TX_OPTIONS);
  }

  /** 核銷: mark attended and recognise revenue (wallet credits carry a unit value). */
  async redeem(tenantId: string, staffId: string, bookingId: string) {
    const r = await this.prisma.db.$transaction(async (tx) => {
      const b = await tx.booking.findFirst({ where: { id: bookingId, tenantId }, include: { wallet: true, session: { select: { startAt: true, minutes: true } } } });
      if (!b) throw notFound('BOOKING_NOT_FOUND');
      const flipped = await tx.booking.updateMany({ where: { id: b.id, tenantId, status: 'BOOKED' }, data: { status: 'REDEEMED' } });
      if (flipped.count === 0) throw conflict('NOT_REDEEMABLE');
      const redemption = await tx.redemption.create({
        data: {
          tenantId,
          branchId: b.branchId,
          bookingId: b.id,
          staffId,
          // Membership revenue allocation per class is a business rule still TBD → NULL.
          amount: b.wallet?.unitValue ?? null,
        },
      });
      const now = Date.now();
      const here = now >= b.session.startAt.getTime() - CLASS_ENTRY_WINDOW_MS && now <= b.session.startAt.getTime() + b.session.minutes * 60_000;
      return { redemption, memberId: b.memberId, here };
    }, TX_OPTIONS);
    // 報到 around class time means the member is in the building: count it in 流量統計 (outside the transaction, best effort).
    if (r.here) await this.visits.recordClassEntry(tenantId, r.redemption.branchId, r.memberId, staffId);
    return r.redemption;
  }

  private async refundCredit(tx: Tx, c: CreditRef) {
    if (c.walletId) {
      await tx.$executeRaw`
        UPDATE member_wallet SET balance = balance + 1
        WHERE id = ${c.walletId}::uuid AND tenant_id = ${c.tenantId}::uuid`;
      await tx.walletTransaction.create({
        data: { tenantId: c.tenantId, walletId: c.walletId, bookingId: c.bookingId, delta: 1, reason: 'REFUND' },
      });
    }
    if (c.membershipUsageId) {
      await tx.$executeRaw`
        UPDATE membership_usage SET used = used - 1
        WHERE id = ${c.membershipUsageId}::uuid AND tenant_id = ${c.tenantId}::uuid AND used > 0`;
    }
  }

  static parseBookInput(body: any, headerKey?: string): BookInput {
    const b = body ?? {};
    const idempotencyKey = (headerKey ?? b.idempotencyKey) as unknown;
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header (8–128 chars) is required');
    }
    if (b.paymentSource !== 'WALLET' && b.paymentSource !== 'MEMBERSHIP') {
      throw badRequest('INVALID_INPUT', 'paymentSource must be WALLET or MEMBERSHIP');
    }
    return { sessionId: b.sessionId, idempotencyKey, paymentSource: b.paymentSource, walletId: b.walletId, membershipId: b.membershipId };
  }
}
