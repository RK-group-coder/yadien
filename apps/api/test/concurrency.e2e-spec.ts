import { randomUUID } from 'node:crypto';
import { book, createMembers, createMembership, createSession, createWorld, prisma, startApp, TestApp, World } from './helpers';

describe('booking rush (concurrency)', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('RUSH');
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('200 members race for 20 seats: exactly 20 win, no overbooking, no negative wallet', async () => {
    const members = await createMembers(w, 200, 1); // each can afford exactly one class
    const s = await createSession(w, { capacity: 20 });

    const results = await Promise.all(
      members.map((m) =>
        book(t, { tenantId: w.tenantId, memberId: m.memberId }, { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId }),
      ),
    );
    const byStatus: Record<string, number> = {};
    for (const r of results) {
      const k = r.status === 201 ? '201' : `${r.status}:${r.body?.code}`;
      byStatus[k] = (byStatus[k] ?? 0) + 1;
    }
    console.log('200-member rush result:', byStatus);

    expect(byStatus['201']).toBe(20);
    expect(byStatus['409:SESSION_FULL']).toBe(180);

    const session = await prisma.session.findUniqueOrThrow({ where: { id: s.id } });
    expect(session.bookedCount).toBe(20);
    expect(await prisma.booking.count({ where: { sessionId: s.id, status: 'BOOKED' } })).toBe(20);

    const wallets = await prisma.memberWallet.findMany({ where: { id: { in: members.map((m) => m.walletId) } } });
    expect(wallets.every((x) => x.balance >= 0)).toBe(true);
    expect(wallets.filter((x) => x.balance === 0)).toHaveLength(20);
    expect(wallets.reduce((a, x) => a + x.balance, 0)).toBe(180);
    expect(await prisma.walletTransaction.count({ where: { walletId: { in: members.map((m) => m.walletId) } } })).toBe(20);

    // winners are exactly the members whose wallet was charged
    const winners = new Set(results.filter((r) => r.status === 201).map((r) => r.body.memberId));
    const charged = new Set(wallets.filter((x) => x.balance === 0).map((x) => x.memberId));
    expect(charged).toEqual(winners);
  });

  it('same member double-clicks 10x with one idempotency key: one booking, one deduction', async () => {
    const [m] = await createMembers(w, 1, 5);
    const s = await createSession(w, { capacity: 20 });
    const key = randomUUID();

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        book(t, { tenantId: w.tenantId, memberId: m.memberId }, { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId }, key),
      ),
    );
    const statuses = results.map((r) => r.status).sort();
    console.log('10x same-key statuses:', statuses.join(','));

    expect(statuses.filter((x) => x === 201)).toHaveLength(1);
    expect(statuses.filter((x) => x === 200)).toHaveLength(9); // replays
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);

    expect(await prisma.booking.count({ where: { sessionId: s.id } })).toBe(1);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: s.id } })).bookedCount).toBe(1);
    expect((await prisma.memberWallet.findUniqueOrThrow({ where: { id: m.walletId } })).balance).toBe(4);
    expect(await prisma.walletTransaction.count({ where: { walletId: m.walletId } })).toBe(1);
  });

  it('same member, 10 parallel requests with different keys for one session: one booking', async () => {
    const [m] = await createMembers(w, 1, 5);
    const s = await createSession(w, { capacity: 20 });
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        book(t, { tenantId: w.tenantId, memberId: m.memberId }, { sessionId: s.id, paymentSource: 'WALLET', walletId: m.walletId }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.body.code === 'ALREADY_BOOKED')).toHaveLength(9);
    expect((await prisma.memberWallet.findUniqueOrThrow({ where: { id: m.walletId } })).balance).toBe(4);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: s.id } })).bookedCount).toBe(1);
  });

  it('monthly quota under concurrency: quota 3, 10 parallel bookings of different sessions → exactly 3', async () => {
    const [m] = await createMembers(w, 1, 0);
    const ms = await createMembership(w, m.memberId, { perMonth: 3 });
    const sessions = [];
    for (let i = 0; i < 10; i++) sessions.push(await createSession(w, { capacity: 20 }));
    const results = await Promise.all(
      sessions.map((s) =>
        book(t, { tenantId: w.tenantId, memberId: m.memberId }, { sessionId: s.id, paymentSource: 'MEMBERSHIP', membershipId: ms.id }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.body?.code === 'QUOTA_EXHAUSTED')).toHaveLength(7);
    const usage = await prisma.membershipUsage.findMany({ where: { membershipId: ms.id } });
    expect(usage.reduce((a, u) => a + u.used, 0)).toBe(3);
    const seats = await prisma.session.aggregate({ where: { id: { in: sessions.map((s) => s.id) } }, _sum: { bookedCount: true } });
    expect(seats._sum.bookedCount).toBe(3); // losers' seats were rolled back
  });
});
