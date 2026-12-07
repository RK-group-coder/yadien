import { randomUUID } from 'node:crypto';
import { api, book, bookedCount, createMembers, createMembership, createSession, createWorld, prisma, startApp, TestApp, tpeDate, walletBalance, World } from './helpers';

describe('booking service', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('BK');
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  const as = (memberId: string) => ({ tenantId: w.tenantId, memberId });

  describe('wallet', () => {
    it('books a seat and deducts exactly one credit', async () => {
      const [m] = await createMembers(w, 1, 3);
      const s = await createSession(w);
      const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('BOOKED');
      expect(await walletBalance(m.walletId)).toBe(2);
      expect(await bookedCount(s.id)).toBe(1);
      const txns = await prisma.walletTransaction.findMany({ where: { walletId: m.walletId } });
      expect(txns.map((x) => [x.delta, x.reason])).toEqual([[-1, 'BOOK']]);
    });

    it('rejects a second booking of the same session by the same member (different key)', async () => {
      const [m] = await createMembers(w, 1, 3);
      const s = await createSession(w);
      expect((await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId })).status).toBe(201);
      const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('ALREADY_BOOKED');
      expect(await walletBalance(m.walletId)).toBe(2);
      expect(await bookedCount(s.id)).toBe(1);
    });

    it('replays an idempotency key, and rejects reusing it for another session', async () => {
      const [m] = await createMembers(w, 1, 3);
      const s1 = await createSession(w);
      const s2 = await createSession(w);
      const key = randomUUID();
      const a = await book(t, as(m.memberId), { sessionId: s1.id, paymentSource: 'WALLET', walletId: m.walletId }, key);
      const b = await book(t, as(m.memberId), { sessionId: s1.id, paymentSource: 'WALLET', walletId: m.walletId }, key);
      expect(a.status).toBe(201);
      expect(b.status).toBe(200);
      expect(b.headers.get('idempotent-replayed')).toBe('true');
      expect(b.body.id).toBe(a.body.id);
      const c = await book(t, as(m.memberId), { sessionId: s2.id, paymentSource: 'WALLET', walletId: m.walletId }, key);
      expect(c.status).toBe(409);
      expect(c.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await walletBalance(m.walletId)).toBe(2);
    });

    it('rejects an empty / expired / wrong-category wallet and releases the seat', async () => {
      const [empty] = await createMembers(w, 1, 0);
      const [expired] = await createMembers(w, 1, 5, { expiresAt: new Date(Date.now() - 1000) });
      const [m] = await createMembers(w, 1, 5);
      const hyroxOnly = await prisma.ticketType.create({ data: { tenantId: w.tenantId, name: 'HYROX only', categoryId: w.otherCategoryId } });
      const wrongCat = await prisma.memberWallet.create({
        data: { tenantId: w.tenantId, memberId: m.memberId, ticketTypeId: hyroxOnly.id, balance: 5, expiresAt: new Date(Date.now() + 9e9) },
      });
      const s = await createSession(w);
      for (const [who, walletId] of [
        [empty.memberId, empty.walletId],
        [expired.memberId, expired.walletId],
        [m.memberId, wrongCat.id],
      ]) {
        const r = await book(t, as(who), { sessionId: s.id, paymentSource: 'WALLET', walletId });
        expect(r.status).toBe(402);
        expect(r.body.code).toBe('INSUFFICIENT_CREDIT');
      }
      expect(await bookedCount(s.id)).toBe(0);
      expect(await prisma.booking.count({ where: { sessionId: s.id } })).toBe(0);
      expect(await walletBalance(expired.walletId)).toBe(5);
    });

    it('wallet that expires before the class cannot pay for it', async () => {
      const [m] = await createMembers(w, 1, 5, { expiresAt: new Date(Date.now() + 3600_000) });
      const s = await createSession(w, { startInHours: 48 });
      const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect(r.status).toBe(402);
    });
  });

  describe('booking window & member status', () => {
    it('rejects before booking opens, hides unpublished sessions, rejects cancelled sessions', async () => {
      const [m] = await createMembers(w, 1, 5);
      const notOpen = await createSession(w, { bookingOpenAt: new Date(Date.now() + 3600_000) });
      const unpublished = await createSession(w, { publishAt: new Date(Date.now() + 3600_000) });
      const cancelled = await createSession(w, { status: 'CANCELLED' });
      const r1 = await book(t, as(m.memberId), { sessionId: notOpen.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect([r1.status, r1.body.code]).toEqual([409, 'BOOKING_NOT_OPEN']);
      const r2 = await book(t, as(m.memberId), { sessionId: unpublished.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect([r2.status, r2.body.code]).toEqual([404, 'SESSION_NOT_FOUND']);
      const r3 = await book(t, as(m.memberId), { sessionId: cancelled.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect([r3.status, r3.body.code]).toEqual([409, 'SESSION_CANCELLED']);
      expect(await walletBalance(m.walletId)).toBe(5);
    });

    it('rejects a suspended member', async () => {
      const [m] = await createMembers(w, 1, 5);
      await prisma.member.update({ where: { id: m.memberId }, data: { status: 'SUSPENDED' } });
      const s = await createSession(w);
      const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect([r.status, r.body.code]).toEqual([409, 'MEMBER_INACTIVE']);
    });

    it('requires an idempotency key', async () => {
      const [m] = await createMembers(w, 1, 5);
      const s = await createSession(w);
      const r = await api(t, 'POST', '/bookings', as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect([r.status, r.body.code]).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);
    });
  });

  describe('membership monthly quota', () => {
    it('consumes the category quota and stops at the limit', async () => {
      const [m] = await createMembers(w, 1, 0);
      const ms = await createMembership(w, m.memberId, { perMonth: 2 });
      const sessions = [await createSession(w), await createSession(w), await createSession(w)];
      const codes = [];
      for (const s of sessions) {
        const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
        codes.push(r.status === 201 ? 201 : r.body.code);
      }
      expect(codes).toEqual([201, 201, 'QUOTA_EXHAUSTED']);
      const usage = await prisma.membershipUsage.findMany({ where: { membershipId: ms.id } });
      expect(usage).toHaveLength(1);
      expect(usage[0]).toMatchObject({ used: 2, quota: 2, sourceKey: 'base' });
      expect(await bookedCount(sessions[2].id)).toBe(0);
    });

    it('unlimited category never decrements but still requires active + paid', async () => {
      const [m] = await createMembers(w, 1, 0);
      const ms = await createMembership(w, m.memberId, { perMonth: null });
      for (let i = 0; i < 3; i++) {
        const s = await createSession(w);
        const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
        expect(r.status).toBe(201);
        expect(r.body.membershipUsageId).toBeNull();
      }
      expect(await prisma.membershipUsage.count({ where: { membershipId: ms.id } })).toBe(0);

      // unpaid month blocks even an unlimited category
      await prisma.membership.update({ where: { id: ms.id }, data: { paidThrough: tpeDate(new Date(Date.now() - 86400_000)) } });
      const s = await createSession(w);
      const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
      expect([r.status, r.body.code]).toEqual([402, 'MEMBERSHIP_UNPAID']);
      expect(await bookedCount(s.id)).toBe(0);

      // paused membership blocks too
      await prisma.membership.update({ where: { id: ms.id }, data: { paidThrough: tpeDate(new Date(Date.now() + 90 * 86400_000)), status: 'PAUSED' } });
      const r2 = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
      expect([r2.status, r2.body.code]).toEqual([409, 'MEMBERSHIP_INACTIVE']);
    });

    it('category not covered by the plan is rejected', async () => {
      const [m] = await createMembers(w, 1, 0);
      const ms = await createMembership(w, m.memberId, { perMonth: 6 });
      const hyroxCourse = await prisma.course.create({ data: { tenantId: w.tenantId, categoryId: w.otherCategoryId, name: 'HYROX', type: 'GROUP' } });
      const s = await createSession(w, { courseId: hyroxCourse.id });
      const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
      expect([r.status, r.body.code]).toEqual([409, 'NO_ENTITLEMENT']);
    });

    it('falls back to an active add-on once the base quota is used up', async () => {
      const [m] = await createMembers(w, 1, 0);
      const ms = await createMembership(w, m.memberId, { perMonth: 1, addon: { perMonth: 1 } });
      const out = [];
      for (let i = 0; i < 3; i++) {
        const s = await createSession(w);
        const r = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
        out.push(r.status === 201 ? 201 : r.body.code);
      }
      expect(out).toEqual([201, 201, 'QUOTA_EXHAUSTED']);
      const usage = await prisma.membershipUsage.findMany({ where: { membershipId: ms.id }, orderBy: { sourceKey: 'asc' } });
      expect(usage.map((u) => u.used)).toEqual([1, 1]);
      expect(usage.some((u) => u.sourceKey === 'base')).toBe(true);
    });

    it("cannot use another member's membership", async () => {
      const [m1, m2] = await createMembers(w, 2, 0);
      const ms = await createMembership(w, m1.memberId, { perMonth: 6 });
      const s = await createSession(w);
      const r = await book(t, as(m2.memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
      expect([r.status, r.body.code]).toEqual([404, 'MEMBERSHIP_NOT_FOUND']);
      expect(await bookedCount(s.id)).toBe(0);
    });
  });

  describe('cancellation', () => {
    it('member cancel before the deadline returns the seat and the wallet credit', async () => {
      const [m] = await createMembers(w, 1, 3);
      const s = await createSession(w, { startInHours: 48 });
      const b = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      const c = await api(t, 'POST', `/bookings/${b.body.id}/cancel`, as(m.memberId));
      expect(c.status).toBe(200);
      expect(c.body.status).toBe('CANCELLED');
      expect(await walletBalance(m.walletId)).toBe(3);
      expect(await bookedCount(s.id)).toBe(0);
      // cancelling again is a no-op (no double refund)
      const again = await api(t, 'POST', `/bookings/${b.body.id}/cancel`, as(m.memberId));
      expect(again.status).toBe(200);
      expect(await walletBalance(m.walletId)).toBe(3);
      // the seat can be booked again by the same member
      const re = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect(re.status).toBe(201);
    });

    it('member cancel before the deadline returns membership quota', async () => {
      const [m] = await createMembers(w, 1, 0);
      const ms = await createMembership(w, m.memberId, { perMonth: 1 });
      const s1 = await createSession(w);
      const s2 = await createSession(w);
      const b = await book(t, as(m.memberId), { sessionId: s1.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
      expect((await book(t, as(m.memberId), { sessionId: s2.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id })).body.code).toBe('QUOTA_EXHAUSTED');
      expect((await api(t, 'POST', `/bookings/${b.body.id}/cancel`, as(m.memberId))).status).toBe(200);
      expect((await book(t, as(m.memberId), { sessionId: s2.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id })).status).toBe(201);
    });

    it('member cancel after the deadline is rejected and nothing is refunded', async () => {
      const [m] = await createMembers(w, 1, 3);
      const s = await createSession(w, { startInHours: 2 }); // deadline = 12h before start
      const b = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect(b.status).toBe(201);
      const c = await api(t, 'POST', `/bookings/${b.body.id}/cancel`, as(m.memberId));
      expect([c.status, c.body.code]).toEqual([409, 'CANCEL_DEADLINE_PASSED']);
      expect(await walletBalance(m.walletId)).toBe(2);
      expect(await bookedCount(s.id)).toBe(1);
    });

    it('branch override of the cancel deadline is honoured', async () => {
      await prisma.branchSettings.create({ data: { tenantId: w.tenantId, branchId: w.branchId, cancelDeadlineHours: 1 } });
      try {
        const [m] = await createMembers(w, 1, 3);
        const s = await createSession(w, { startInHours: 2 });
        const b = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
        const c = await api(t, 'POST', `/bookings/${b.body.id}/cancel`, as(m.memberId));
        expect(c.status).toBe(200);
      } finally {
        await prisma.branchSettings.delete({ where: { branchId: w.branchId } });
      }
    });

    it('停課: cancelling a session refunds every booking (wallet and membership)', async () => {
      const members = await createMembers(w, 3, 2);
      const ms = await createMembership(w, members[2].memberId, { perMonth: 4 });
      const s = await createSession(w);
      await book(t, as(members[0].memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: members[0].walletId });
      await book(t, as(members[1].memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: members[1].walletId });
      await book(t, as(members[2].memberId), { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id });
      expect(await bookedCount(s.id)).toBe(3);

      const r = await api(t, 'POST', `/admin/sessions/${s.id}/cancel`, { tenantId: w.tenantId, staffId: w.staffId });
      expect(r.status).toBe(200);
      expect(r.body.refunded).toBe(3);
      expect(await walletBalance(members[0].walletId)).toBe(2);
      expect(await walletBalance(members[1].walletId)).toBe(2);
      const usage = await prisma.membershipUsage.findFirstOrThrow({ where: { membershipId: ms.id } });
      expect(usage.used).toBe(0);
      const after = await prisma.session.findUniqueOrThrow({ where: { id: s.id } });
      expect(after).toMatchObject({ status: 'CANCELLED', bookedCount: 0 });
      expect(await prisma.booking.count({ where: { sessionId: s.id, status: 'BOOKED' } })).toBe(0);

      const late = await book(t, as(members[0].memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: members[0].walletId });
      expect([late.status, late.body.code]).toEqual([409, 'SESSION_CANCELLED']);
      const twice = await api(t, 'POST', `/admin/sessions/${s.id}/cancel`, { tenantId: w.tenantId, staffId: w.staffId });
      expect(twice.status).toBe(409);
    });
  });

  describe('admin session creation & redemption', () => {
    it('derives publish_at / booking_open_at from settings with branch override', async () => {
      await prisma.branchSettings.create({ data: { tenantId: w.tenantId, branchId: w.branchId, bookingOpenDays: 3 } });
      try {
        const startAt = new Date(Date.now() + 10 * 86400_000);
        const r = await api(t, 'POST', '/admin/sessions', { tenantId: w.tenantId, staffId: w.staffId }, {
          branchId: w.branchId,
          courseId: w.courseId,
          coachId: w.coachId,
          roomId: w.roomId,
          startAt: startAt.toISOString(),
          capacity: 20,
        });
        expect(r.status).toBe(201);
        expect(new Date(r.body.bookingOpenAt).getTime()).toBe(startAt.getTime() - 3 * 86400_000); // branch override
        expect(new Date(r.body.publishAt).getTime()).toBe(startAt.getTime() - 30 * 86400_000); // tenant default
        const clash = await api(t, 'POST', '/admin/sessions', { tenantId: w.tenantId, staffId: w.staffId }, {
          branchId: w.branchId,
          courseId: w.courseId,
          coachId: w.coachId,
          roomId: w.roomId,
          startAt: new Date(startAt.getTime() + 10 * 60_000).toISOString(),
        });
        expect([clash.status, clash.body.code]).toEqual([409, 'SLOT_CONFLICT']);
      } finally {
        await prisma.branchSettings.delete({ where: { branchId: w.branchId } });
      }
    });

    it('核銷 records a redemption with the credit unit value (revenue on redemption)', async () => {
      const [m] = await createMembers(w, 1, 2, { unitValue: 350 });
      const s = await createSession(w);
      const b = await book(t, as(m.memberId), { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId });
      expect(await prisma.redemption.count({ where: { bookingId: b.body.id } })).toBe(0); // nothing recognised at booking
      const r = await api(t, 'POST', `/admin/bookings/${b.body.id}/redeem`, { tenantId: w.tenantId, staffId: w.staffId });
      expect(r.status).toBe(200);
      expect(Number(r.body.amount)).toBe(350);
      const again = await api(t, 'POST', `/admin/bookings/${b.body.id}/redeem`, { tenantId: w.tenantId, staffId: w.staffId });
      expect(again.status).toBe(409);
      const c = await api(t, 'POST', `/bookings/${b.body.id}/cancel`, as(m.memberId));
      expect(c.status).toBe(409);
    });
  });
});
