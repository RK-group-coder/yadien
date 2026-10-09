import { PrismaService } from '../src/prisma/prisma.service';
import { TenantScopeViolation } from '../src/prisma/tenant-guard.extension';
import { api, book, bookedCount, createMembers, createSession, createWorld, prisma, startApp, TestApp, walletBalance, World } from './helpers';

describe('tenant isolation', () => {
  let t: TestApp;
  let A: World;
  let B: World;
  let aMember: { memberId: string; walletId: string };
  let bMember: { memberId: string; walletId: string };
  let bSessionId: string;
  let aSessionId: string;

  beforeAll(async () => {
    t = await startApp();
    A = await createWorld('A');
    B = await createWorld('B');
    [aMember] = await createMembers(A, 1);
    [bMember] = await createMembers(B, 1);
    aSessionId = (await createSession(A)).id;
    bSessionId = (await createSession(B)).id;
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  it('rejects requests without a valid X-Tenant-Id', async () => {
    const r = await api(t, 'GET', `/branches/${A.branchId}/sessions`, { tenantId: 'not-a-uuid' });
    expect(r.status).toBe(400);
    const r2 = await api(t, 'GET', `/branches/${A.branchId}/sessions`, { tenantId: '00000000-0000-4000-8000-000000000000' });
    expect(r2.status).toBe(404);
  });

  it('each tenant lists only its own sessions', async () => {
    const a = await api(t, 'GET', `/branches/${A.branchId}/sessions`, { tenantId: A.tenantId });
    expect(a.status).toBe(200);
    expect(a.body.map((s: any) => s.id)).toEqual([aSessionId]);
  });

  it("tenant A cannot read tenant B's branch sessions", async () => {
    const r = await api(t, 'GET', `/branches/${B.branchId}/sessions`, { tenantId: A.tenantId });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe('BRANCH_NOT_FOUND');
    const c = await api(t, 'GET', `/branches/${B.branchId}/available-coaches?startAt=${new Date().toISOString()}`, { tenantId: A.tenantId });
    expect(c.status).toBe(404);
  });

  it("tenant A's member cannot book tenant B's session", async () => {
    const r = await book(t, { tenantId: A.tenantId, memberId: aMember.memberId }, {
      sessionId: bSessionId,
      paymentSource: 'WALLET',
      walletId: aMember.walletId,
    });
    expect(r.status).toBe(404);
    expect(r.body.code).toBe('SESSION_NOT_FOUND');
    expect(await bookedCount(bSessionId)).toBe(0);
    expect(await walletBalance(aMember.walletId)).toBe(5);
  });

  it("a member cannot act under another tenant's header (auth bound to tenant)", async () => {
    // B's member presenting tenant A's header is not authenticated in A.
    const r = await book(t, { tenantId: A.tenantId, memberId: bMember.memberId }, {
      sessionId: bSessionId,
      paymentSource: 'WALLET',
      walletId: bMember.walletId,
    });
    expect(r.status).toBe(401);
    // A's member presenting tenant B's header is not authenticated in B either.
    const r2 = await book(t, { tenantId: B.tenantId, memberId: aMember.memberId }, {
      sessionId: bSessionId,
      paymentSource: 'WALLET',
      walletId: aMember.walletId,
    });
    expect(r2.status).toBe(401);
    expect(await bookedCount(bSessionId)).toBe(0);
  });

  it("cannot pay with another tenant's wallet even inside own tenant", async () => {
    const r = await book(t, { tenantId: A.tenantId, memberId: aMember.memberId }, {
      sessionId: aSessionId,
      paymentSource: 'WALLET',
      walletId: bMember.walletId,
    });
    expect(r.status).toBe(402);
    expect(await bookedCount(aSessionId)).toBe(0); // seat released by rollback
    expect(await walletBalance(bMember.walletId)).toBe(5);
  });

  it("tenant A staff cannot cancel tenant B's session or booking", async () => {
    const ok = await book(t, { tenantId: B.tenantId, memberId: bMember.memberId }, {
      sessionId: bSessionId,
      paymentSource: 'WALLET',
      walletId: bMember.walletId,
    });
    expect(ok.status).toBe(201);
    const s = await api(t, 'POST', `/admin/sessions/${bSessionId}/cancel`, { tenantId: A.tenantId, staffId: A.staffId });
    expect(s.status).toBe(404);
    const c = await api(t, 'POST', `/bookings/${ok.body.id}/cancel`, { tenantId: A.tenantId, memberId: aMember.memberId });
    expect(c.status).toBe(404);
    // B's staff header under tenant A is not recognised
    const x = await api(t, 'POST', `/admin/sessions/${bSessionId}/cancel`, { tenantId: A.tenantId, staffId: B.staffId });
    expect(x.status).toBe(401);
    expect(await bookedCount(bSessionId)).toBe(1);
  });

  it('the tenant-guarded Prisma client refuses unscoped queries', async () => {
    const svc = new PrismaService();
    try {
      await expect(svc.db.session.findMany({})).rejects.toBeInstanceOf(TenantScopeViolation);
      await expect(svc.db.booking.findFirst({ where: { id: bSessionId } })).rejects.toBeInstanceOf(TenantScopeViolation);
      await expect(
        svc.db.member.create({ data: { phone: 'x', name: 'x' } as any }),
      ).rejects.toBeInstanceOf(TenantScopeViolation);
      await expect(svc.db.session.findMany({ where: { tenantId: A.tenantId } })).resolves.toHaveLength(1);
    } finally {
      await svc.onModuleDestroy();
    }
  });
});
