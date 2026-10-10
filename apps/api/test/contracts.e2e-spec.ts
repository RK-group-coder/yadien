import { api, createMembers, createMembership, createWorld, prisma, startApp, TestApp, World } from './helpers';

/** 會員檔案 + 合約設定: versioned contract terms. */
describe('contracts', () => {
  let t: TestApp;
  let w: World;
  let other: World;

  beforeAll(async () => {
    t = await startApp();
    w = await createWorld('CONTRACT');
    other = await createWorld('CONTRACT-OTHER');
  });
  afterAll(async () => {
    await t.close();
    await prisma.$disconnect();
  });

  const staff = () => ({ tenantId: w.tenantId, staffId: w.staffId });

  it('publishes versions per scope; members keep the version they signed', async () => {
    const [m] = await createMembers(w, 1);
    const ms = await createMembership(w, m.memberId, { perMonth: 4 });
    const who = { tenantId: w.tenantId, memberId: m.memberId };

    // nothing published yet
    let p = await api(t, 'GET', '/me/profile', who);
    expect(p.status).toBe(200);
    expect(p.body.general).toBeNull();
    expect(p.body.memberships).toHaveLength(1);
    expect(p.body.memberships[0]).toMatchObject({ id: ms.id, contract: null, signedAt: null, newerVersion: null });
    expect(p.body.member).toMatchObject({ id: m.memberId, status: 'ACTIVE' });

    const g = await api(t, 'POST', '/admin/contracts', staff(), { passPlanId: null, title: '  會員規章 ', body: '一、入場\r\n請出示 QR Code' });
    expect(g.status).toBe(201);
    expect(g.body).toMatchObject({ version: 1, title: '會員規章', body: '一、入場\n請出示 QR Code', passPlanId: null, publishedBy: 'boss' });
    const v1 = await api(t, 'POST', '/admin/contracts', staff(), { passPlanId: ms.passPlanId, title: '方案合約', body: '第一條 v1' });
    expect(v1.body.version).toBe(1);

    // not signed yet: the plan's current terms apply
    p = await api(t, 'GET', '/me/profile', who);
    expect(p.body.general).toMatchObject({ version: 1, title: '會員規章' });
    expect(p.body.memberships[0]).toMatchObject({ signedAt: null, contract: { id: v1.body.id, version: 1 } });

    // the member signs v1 (sign-up flow is outside this slice), then the store publishes v2
    await prisma.membership.update({ where: { id: ms.id }, data: { contractVersionId: v1.body.id, contractSignedAt: new Date() } });
    const v2 = await api(t, 'POST', '/admin/contracts', staff(), { passPlanId: ms.passPlanId, title: '方案合約', body: '第一條 v2' });
    expect(v2.body.version).toBe(2);
    p = await api(t, 'GET', '/me/profile', who);
    expect(p.body.memberships[0]).toMatchObject({ contract: { id: v1.body.id, version: 1, body: '第一條 v1' }, newerVersion: 2 });
    expect(p.body.memberships[0].signedAt).toBeTruthy();

    // the general rules number their versions independently of the plan
    const g2 = await api(t, 'POST', '/admin/contracts', staff(), { passPlanId: null, title: '會員規章', body: '修訂' });
    expect(g2.body.version).toBe(2);

    const list = await api(t, 'GET', '/admin/contracts', staff());
    expect(list.status).toBe(200);
    expect(list.body.canEdit).toBe(true);
    expect(list.body.scopes[0]).toMatchObject({ passPlan: null, current: { version: 2 } });
    const scope = list.body.scopes.find((s: any) => s.passPlan?.id === ms.passPlanId);
    expect(scope.current).toMatchObject({ version: 2, body: '第一條 v2' });
    expect(scope.history.map((h: any) => [h.version, h.signedCount])).toEqual([[2, 0], [1, 1]]);

    const old = await api(t, 'GET', `/admin/contracts/${v1.body.id}`, staff());
    expect(old.body).toMatchObject({ version: 1, body: '第一條 v1', passPlanId: ms.passPlanId });
  });

  it('needs the contracts.manage permission to publish', async () => {
    const role = await prisma.role.create({ data: { tenantId: w.tenantId, name: 'desk', permissions: ['booking:redeem'] } });
    const desk = await prisma.staff.create({ data: { tenantId: w.tenantId, roleId: role.id, name: 'desk', email: `desk@${w.tenantId}` } });
    const who = { tenantId: w.tenantId, staffId: desk.id };
    expect((await api(t, 'GET', '/admin/contracts', who)).body.canEdit).toBe(false);
    const r = await api(t, 'POST', '/admin/contracts', who, { passPlanId: null, title: 'x', body: 'y' });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('FORBIDDEN');

    const editor = await prisma.role.create({ data: { tenantId: w.tenantId, name: 'editor', permissions: ['contracts.manage'] } });
    const ed = await prisma.staff.create({ data: { tenantId: w.tenantId, roleId: editor.id, name: 'ed', email: `ed@${w.tenantId}` } });
    expect((await api(t, 'POST', '/admin/contracts', { tenantId: w.tenantId, staffId: ed.id }, { passPlanId: null, title: 'x', body: 'y' })).status).toBe(201);
  });

  it('validates input and keeps tenants apart', async () => {
    const bad = async (body: unknown) => (await api(t, 'POST', '/admin/contracts', staff(), body)).status;
    expect(await bad({ passPlanId: null, title: '', body: 'y' })).toBe(400);
    expect(await bad({ passPlanId: null, title: 'x'.repeat(81), body: 'y' })).toBe(400);
    expect(await bad({ passPlanId: null, title: 'x', body: '   ' })).toBe(400);
    expect(await bad({ passPlanId: 'nope', title: 'x', body: 'y' })).toBe(400);

    const [m] = await createMembers(other, 1);
    const foreign = await createMembership(other, m.memberId, { perMonth: 4 });
    expect(await bad({ passPlanId: foreign.passPlanId, title: 'x', body: 'y' })).toBe(404);

    const mine = await api(t, 'POST', '/admin/contracts', staff(), { passPlanId: null, title: 'x', body: 'y' });
    expect((await api(t, 'GET', `/admin/contracts/${mine.body.id}`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(404);
    // the other tenant sees none of these
    const theirs = await api(t, 'GET', '/admin/contracts', { tenantId: other.tenantId, staffId: other.staffId });
    expect(theirs.body.scopes[0]).toMatchObject({ passPlan: null, current: null, history: [] });
  });
});
