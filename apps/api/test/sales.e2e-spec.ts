import { randomUUID } from "node:crypto";
import { api, createWorld, prisma, startApp, TestApp, World } from "./helpers";
import { monthAfter } from "../src/sales/sales.service";
import { localDate } from "../src/common/time";

describe("sales workspace / TO approval / handwritten agreements", () => {
  let app: TestApp,
    w: World,
    other: World,
    sales: { tenantId: string; staffId: string },
    peer: typeof sales,
    boss: typeof sales;
  let path: string,
    planId: string,
    versionId: string,
    otherPlanId: string,
    leadId: string,
    requestId: string,
    agreementId: string,
    memberId: string,
    fileId: string;
  let phone = 930000000;
  const signature = [
    [
      [0.1, 0.2],
      [0.3, 0.7],
      [0.5, 0.2],
      [0.7, 0.8],
    ],
  ];
  const newLead = async (who = sales) => {
    const r = await api(app, "POST", `${path}/leads`, who, {
      name: "測試客人",
      phone: String(++phone),
      note: "測試名單",
    });
    expect(r.status).toBe(201);
    return r.body;
  };
  const request = async (id = leadId) => {
    const r = await api(app, "POST", `${path}/requests`, sales, {
      leadId: id,
      planId,
      offerPrice: 1200,
      reason: "測試優惠",
    });
    expect(r.status).toBe(201);
    return r.body;
  };
  const signing = (id = leadId, req: string | null = requestId) => ({
    leadId: id,
    planId,
    versionId,
    consent: true,
    signerName: "測試客人",
    signature,
    expectedPrice: req ? 1200 : 1500,
    toRequestId: req,
  });
  const generated = async (id = leadId, req: string | null = requestId) => {
    const input = signing(id, req);
    const r = await api(app, 'POST', `${path}/agreements/preview`, sales, input);
    expect(r.status).toBe(201);
    return { ...input, documentDigest: r.body.digest };
  };
  beforeAll(async () => {
    app = await startApp('3mb');
    w = await createWorld("SALES");
    other = await createWorld("SALES OTHER");
    path = `/sales/branches/${w.branchId}`;
    boss = { tenantId: w.tenantId, staffId: w.staffId };
    const role = await prisma.role.create({
      data: {
        tenantId: w.tenantId,
        name: "sales",
        permissions: ["sales.workspace"],
      },
    });
    const people = [];
    for (const n of ["seller", "peer"]) {
      const s = await prisma.staff.create({
        data: {
          tenantId: w.tenantId,
          roleId: role.id,
          name: n,
          email: `${n}@sales.test`,
        },
      });
      await prisma.staffBranch.create({
        data: { tenantId: w.tenantId, branchId: w.branchId, staffId: s.id },
      });
      people.push({ tenantId: w.tenantId, staffId: s.id });
    }
    [sales, peer] = people;
    const p = await prisma.passPlan.create({
      data: {
        tenantId: w.tenantId,
        code: "SALES",
        name: "測試方案",
        monthlyPrice: 1500,
        contractMonths: 12,
        billingMode: "MANUAL",
      },
    });
    planId = p.id;
    otherPlanId = (
      await prisma.passPlan.create({
        data: {
          tenantId: w.tenantId,
          code: "SECOND",
          name: "另一方案",
          monthlyPrice: 1800,
          contractMonths: 6,
        },
      })
    ).id;
    versionId = (
      await prisma.contractVersion.create({
        data: {
          tenantId: w.tenantId,
          passPlanId: planId,
          version: 1,
          title: "測試合約（不對外使用）",
          body: "僅限軟體測試。會員 {{會員姓名}} 選擇 {{方案名稱}}，{{合約週期}}；成交月費 {{合約金額}}。",
          publishedById: w.staffId,
        },
      })
    ).id;
  });
  afterAll(async () => {
    await app?.close();
    await prisma.$disconnect();
  });
  it("scopes workspaces by branch, tenant and permissions; sales has no manager metrics", async () => {
    const r = await api(app, "GET", path, sales);
    expect(r.status).toBe(200);
    expect(r.body.manager).toBe(false);
    expect(r.body.metrics).toBeNull();
    expect(r.body.plans[0].terms.id).toBe(versionId);
    expect(
      (
        await api(app, "GET", path, {
          tenantId: other.tenantId,
          staffId: other.staffId,
        })
      ).status,
    ).toBe(401);
    expect((await api(app, "GET", path, { tenantId: w.tenantId })).status).toBe(
      401,
    );
    const role = await prisma.role.create({
      data: {
        tenantId: w.tenantId,
        name: "no access",
        permissions: ["traffic.view"],
      },
    });
    const s = await prisma.staff.create({
      data: {
        tenantId: w.tenantId,
        roleId: role.id,
        name: "none",
        email: "none@sales.test",
      },
    });
    await prisma.staffBranch.create({
      data: { tenantId: w.tenantId, staffId: s.id, branchId: w.branchId },
    });
    expect(
      (await api(app, "GET", path, { tenantId: w.tenantId, staffId: s.id }))
        .status,
    ).toBe(403);
  });
  it("keeps leads unconverted, validates duplicates and isolates another specialist", async () => {
    const l = await newLead();
    leadId = l.id;
    expect(l.status).toBe("UNBOOKED");
    expect(
      (
        await api(app, "POST", `${path}/leads`, sales, {
          name: l.name,
          phone: l.phone,
        })
      ).body.code,
    ).toBe("DUPLICATE_LEAD");
    expect(
      (
        await api(app, "PATCH", `${path}/leads/${leadId}`, sales, {
          status: "CONVERTED",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api(app, "PATCH", `${path}/leads/${leadId}`, peer, {
          status: "FOLLOWING",
        })
      ).status,
    ).toBe(404);
    expect((await api(app, "GET", path, peer)).body.leads).toHaveLength(0);
    expect(
      (
        await api(app, "PATCH", `${path}/leads/${leadId}`, sales, {
          status: "UNVISITED",
          followUpAt: "not-date",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api(app, "PATCH", `${path}/leads/${leadId}`, sales, {
          status: "FOLLOWING",
          followUpAt: new Date().toISOString(),
        })
      ).status,
    ).toBe(200);
  });
  it("persists visit logs and GFP / InBody attachments with protected downloads", async () => {
    expect(
      (
        await api(app, "POST", `${path}/leads/${leadId}/visits`, sales, {
          note: "第一次參觀，完成 InBody",
        })
      ).status,
    ).toBe(201);
    const bytes = Buffer.from("%PDF-1.4\nTest only (no personal data)");
    const f = await api(
      app,
      "POST",
      `${path}/leads/${leadId}/attachments`,
      sales,
      { kind: "GFP", name: "gfp-test.pdf", base64: bytes.toString("base64") },
    );
    expect(f.status).toBe(201);
    fileId = f.body.id;
    expect(
      (
        await api(app, "POST", `${path}/leads/${leadId}/attachments`, sales, {
          kind: "INBODY",
          name: "unsafe.svg",
          base64: Buffer.from("<svg>not accepted</svg>").toString("base64"),
        })
      ).status,
    ).toBe(400);
    expect(
      (await api(app, "GET", `${path}/attachments/${fileId}`, peer)).status,
    ).toBe(404);
    const file = await fetch(app.baseUrl + `${path}/attachments/${fileId}`, {
      headers: { "x-tenant-id": w.tenantId, "x-staff-id": sales.staffId },
    });
    expect(file.headers.get("content-disposition")).toContain("attachment;");
    expect(Buffer.from(await file.arrayBuffer()).equals(bytes)).toBe(true);
    const state = (await api(app, "GET", path, sales)).body;
    expect(state.leads[0].visits).toHaveLength(1);
    expect(state.leads[0].attachments[0].data).toBeUndefined();
  });
  it('accepts a 2 MiB InBody file and rejects larger payloads', async () => {
    const l=await newLead();
    const bytes=Buffer.alloc(2*1024*1024,32);bytes.write('%PDF-1.4\n');
    const upload={kind:'INBODY',name:'inbody-test.pdf',base64:bytes.toString('base64')};
    expect((await api(app,'POST',`${path}/leads/${l.id}/attachments`,sales,upload)).status).toBe(201);
    const oversized=Buffer.concat([bytes,Buffer.from('x')]);
    expect((await api(app,'POST',`${path}/leads/${l.id}/attachments`,sales,{...upload,base64:oversized.toString('base64')})).status).toBe(400);
  });
  it("validates TO prices and refuses approval by a sales specialist", async () => {
    for (const offerPrice of [0, -1, 1500, 1600, 1200.555])
      expect(
        (
          await api(app, "POST", `${path}/requests`, sales, {
            leadId,
            planId,
            offerPrice,
            reason: "test",
          })
        ).status,
      ).toBe(400);
    requestId = (await request()).id;
    expect(
      (
        await api(app, "POST", `${path}/requests/${requestId}/review`, sales, {
          status: "APPROVED",
          reply: "self",
        })
      ).status,
    ).toBe(403);
    const own = await newLead(boss);
    const req = await api(app, "POST", `${path}/requests`, boss, {
      leadId: own.id,
      planId,
      offerPrice: 1300,
      reason: "self review test",
    });
    expect(
      (
        await api(app, "POST", `${path}/requests/${req.body.id}/review`, boss, {
          status: "APPROVED",
          reply: "self",
        })
      ).body.code,
    ).toBe("SELF_APPROVAL");
  });
  it("blocks an unapproved discount and rolls back conversion", async () => {
    expect(
      (await api(app, "POST", `${path}/agreements`, sales, signing())).body
        .code,
    ).toBe("OFFER_NOT_APPROVED");
    expect(
      (await prisma.salesLead.findUniqueOrThrow({ where: { id: leadId } }))
        .status,
    ).toBe("FOLLOWING");
    expect(
      await prisma.salesAgreement.count({ where: { tenantId: w.tenantId } }),
    ).toBe(0);
  });
  it("manager approval appears only in requester inbox; read acknowledgement persists", async () => {
    expect(
      (
        await api(app, "POST", `${path}/requests/${requestId}/review`, boss, {
          status: "APPROVED",
          reply: "同意本次指定名單優惠",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api(app, "POST", `${path}/requests/${requestId}/review`, boss, {
          status: "REJECTED",
          reply: "again",
        })
      ).status,
    ).toBe(409);
    const inbox = (await api(app, "GET", path, sales)).body.requests;
    expect(inbox.find((r: any) => r.id === requestId)).toMatchObject({
      status: "APPROVED",
      readAt: null,
      reply: "同意本次指定名單優惠",
    });
    expect((await api(app, "GET", path, peer)).body.requests).toHaveLength(0);
    await api(app, "POST", `${path}/requests/${requestId}/read`, sales);
    expect(
      (
        await prisma.salesToRequest.findUniqueOrThrow({
          where: { id: requestId },
        })
      ).readAt,
    ).not.toBeNull();
  });
  it("cannot borrow another lead approval; validates consent, signature and exact price", async () => {
    const l = await newLead();
    expect(
      (await api(app, "POST", `${path}/agreements`, sales, signing(l.id))).body
        .code,
    ).toBe("OFFER_NOT_APPROVED");
    for (const patch of [
      { consent: false },
      { signature: [] },
      {
        signature: [
          [
            [0.1, 0.1],
            [0.1001, 0.1],
          ],
        ],
      },
      { signerName: "另一個人" },
    ])
      expect(
        (
          await api(app, "POST", `${path}/agreements`, sales, {
            ...signing(),
            ...patch,
          })
        ).status,
      ).toBe(400);
    expect(
      (
        await api(app, "POST", `${path}/agreements`, sales, {
          ...signing(),
          expectedPrice: 1,
        })
      ).body.code,
    ).toBe("PRICE_CHANGED");
    expect(
      (
        await prisma.salesToRequest.findUniqueOrThrow({
          where: { id: requestId },
        })
      ).status,
    ).toBe("APPROVED");
  });
  it('generates only for the assigned specialist, without consuming offers or converting leads', async () => {
    const preview = await api(app, 'POST', `${path}/agreements/preview`, sales, signing());
    expect(preview.status).toBe(201);
    expect(preview.body.fields['會員姓名']).toBe('測試客人');
    expect(preview.body.fields['合約金額']).toBe('NT$ 1200 / 月');
    expect((await api(app, 'POST', `${path}/agreements/preview`, peer, signing())).status).toBe(404);
    expect((await api(app, 'POST', `${path}/agreements/preview`, boss, signing())).status).toBe(403);
    expect((await prisma.salesToRequest.findUniqueOrThrow({ where: { id: requestId } })).status).toBe('APPROVED');
    expect((await prisma.salesLead.findUniqueOrThrow({ where: { id: leadId } })).status).not.toBe('CONVERTED');
  });
  it('requires a generated document and rejects altered digest, period or member data atomically', async () => {
    const l = await newLead();
    const input = await generated(l.id, null);
    for (const documentDigest of [undefined, 'altered']) {
      const r = await api(app, 'POST', `${path}/agreements`, sales, { ...input, documentDigest });
      expect(r.body.code).toBe('CONTRACT_CHANGED');
    }
    await prisma.passPlan.update({ where: { id: planId }, data: { contractMonths: 6 } });
    expect((await api(app, 'POST', `${path}/agreements`, sales, input)).body.code).toBe('CONTRACT_CHANGED');
    await prisma.passPlan.update({ where: { id: planId }, data: { contractMonths: 12 } });
    await prisma.salesLead.update({ where: { id: l.id }, data: { name: '新姓名' } });
    expect((await api(app, 'POST', `${path}/agreements`, sales, { ...input, signerName: '新姓名' })).body.code).toBe('CONTRACT_CHANGED');
    expect(await prisma.salesAgreement.count({ where: { leadId: l.id } })).toBe(0);
    expect(await prisma.member.count({ where: { tenantId: w.tenantId, phone: l.phone } })).toBe(0);
    expect((await prisma.salesLead.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('UNBOOKED');
  });
  it('exposes supported merge fields and restricts publishing to contract admins or sales managers', async () => {
    const fields = await api(app, 'GET', '/admin/contracts', sales);
    expect(fields.body.canEdit).toBe(false);
    expect(fields.body.fields.map((f: any) => f.key)).toEqual(expect.arrayContaining(['會員姓名', '合約金額', '合約週期']));
    const draft = { passPlanId: otherPlanId, title: '測試 {{會員姓名}}', body: '會員 {{會員姓名}}，成交 {{合約金額}}，週期 {{合約週期}}。' };
    expect((await api(app, 'POST', '/admin/contracts', sales, draft)).status).toBe(403);
    expect((await api(app, 'POST', '/admin/contracts', boss, { ...draft, body: '{{未設定欄位}}' })).body.code).toBe('UNKNOWN_CONTRACT_FIELD');
    expect((await api(app, 'POST', '/admin/contracts', boss, { ...draft, body: '{{會員姓名}' })).status).toBe(400);
    expect((await api(app, 'POST', '/admin/contracts', boss, { ...draft, passPlanId: null })).status).toBe(400);
    // Match the actual sales-manager permission set rather than the owner wildcard.
    const role = await prisma.role.create({ data: { tenantId: w.tenantId, name: 'contract sales manager', permissions: ['sales.workspace', 'sales.approve'] } });
    const manager = await prisma.staff.create({ data: { tenantId: w.tenantId, roleId: role.id, name: 'manager', email: 'contracts-manager@test.local' } });
    expect((await api(app, 'POST', '/admin/contracts', { tenantId: w.tenantId, staffId: manager.id }, draft)).status).toBe(201);
  });
  it("saves immutable terms / signature / price, converts lead and preserves history", async () => {
    const input = await generated();
    const preview = await api(app, 'POST', `${path}/agreements/preview`, sales, input);
    const r = await api(app, "POST", `${path}/agreements`, sales, input);
    expect(r.status).toBe(201);
    agreementId = r.body.id;
    memberId = r.body.memberId;
    const a = (
      await api(app, "GET", `${path}/agreements/${agreementId}`, sales)
    ).body;
    expect(a.signature).toEqual(signature);
    expect(Number(a.agreedPrice)).toBe(1200);
    expect(a.contractVersionId).toBe(versionId);
    expect(a.terms).toBe(preview.body.body);
    expect(a.title).toBe(preview.body.title);
    expect(a.terms).toContain('12 個月');
    expect(a.terms).toContain('NT$ 1200 / 月');
    expect(a.terms).toContain('NT$ 14400');
    expect(a.terms).not.toContain('{{');
    expect(
      (await api(app, "GET", `${path}/agreements/${agreementId}`, peer)).status,
    ).toBe(404);
    const m = await prisma.membership.findFirstOrThrow({
      where: { tenantId: w.tenantId, memberId },
    });
    expect(Number(m.agreedMonthlyPrice)).toBe(1200);
    expect(m.paidThrough).toBeNull();
    const state = (await api(app, "GET", path, sales)).body;
    const lead = state.leads.find((l: any) => l.id === leadId);
    expect(lead.status).toBe("CONVERTED");
    expect(lead.attachments).toHaveLength(1);
    expect(lead.visits).toHaveLength(1);
    expect(state.customers.some((c: any) => c.id === memberId)).toBe(true);
    expect(
      (
        await prisma.salesToRequest.findUniqueOrThrow({
          where: { id: requestId },
        })
      ).status,
    ).toBe("USED");
    const profile = await api(app, "GET", "/me/profile", {
      tenantId: w.tenantId,
      memberId,
    });
    expect(profile.status).toBe(200);
    expect(profile.body.memberships[0].contract.body).toBe(a.terms);
    expect(profile.body.memberships[0].signedCopy).toMatchObject({ id: agreementId, signature, signerName: '測試客人' });
    const unrelated = await api(app, 'GET', '/me/profile', { tenantId: other.tenantId, memberId });
    expect(unrelated.status).not.toBe(200);
    // Member summary also reports the agreed (not catalogue) monthly price.
    const summary = await api(app, "GET", "/me/summary", {
      tenantId: w.tenantId,
      memberId,
    });
    expect(summary.status).toBe(200);
    expect(Number(summary.body.memberships[0].monthlyPrice)).toBe(1200);
    expect(
      (await api(app, "POST", `${path}/agreements`, sales, signing())).body
        .code,
    ).toBe("ALREADY_CONVERTED");
  });
  it("prevents simultaneous double signatures with one atomic conversion", async () => {
    const l = await newLead();
    const input = await generated(l.id, null);
    const results = await Promise.all([
      api(app, "POST", `${path}/agreements`, sales, input),
      api(app, "POST", `${path}/agreements`, sales, input),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.salesAgreement.count({ where: { leadId: l.id } })).toBe(
      1,
    );
  });
  it("supports rejection and resubmission; rejected prices remain unusable", async () => {
    const l = await newLead();
    const req = await request(l.id);
    expect(
      (
        await api(app, "POST", `${path}/requests/${req.id}/review`, boss, {
          status: "REJECTED",
          reply: "請調整方案",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api(
          app,
          "POST",
          `${path}/agreements`,
          sales,
          signing(l.id, req.id),
        )
      ).body.code,
    ).toBe("OFFER_NOT_APPROVED");
    expect((await request(l.id)).id).not.toBe(req.id);
  });
  it("rejects stale contract versions and stale catalogue prices", async () => {
    const l = await newLead();
    const req = await request(l.id);
    await api(app, "POST", `${path}/requests/${req.id}/review`, boss, {
      status: "APPROVED",
      reply: "ok",
    });
    await prisma.passPlan.update({
      where: { id: planId },
      data: { monthlyPrice: 1600 },
    });
    expect(
      (
        await api(
          app,
          "POST",
          `${path}/agreements`,
          sales,
          signing(l.id, req.id),
        )
      ).body.code,
    ).toBe("OFFER_NOT_APPROVED");
    await prisma.passPlan.update({
      where: { id: planId },
      data: { monthlyPrice: 1500 },
    });
    await prisma.contractVersion.create({
      data: {
        tenantId: w.tenantId,
        passPlanId: planId,
        version: 2,
        title: "新條款",
        body: "新版測試條款",
        publishedById: w.staffId,
      },
    });
    expect(
      (
        await api(
          app,
          "POST",
          `${path}/agreements`,
          sales,
          signing(l.id, req.id),
        )
      ).body.code,
    ).toBe("TERMS_CHANGED");
    expect(
      (await api(app, "GET", `${path}/agreements/${agreementId}`, sales)).body
        .terms,
    ).toContain("僅限軟體測試");
    const profile = await api(app, 'GET', '/me/profile', { tenantId: w.tenantId, memberId });
    expect(profile.body.memberships[0].contract.version).toBe(1);
    expect(profile.body.memberships[0].newerVersion).toBe(2);
    expect(profile.body.memberships[0].contract.body).toContain('NT$ 1200 / 月');
    expect(profile.body.memberships[0].signedCopy.signature).toEqual(signature);
  });
  it("lists contracts expiring within one calendar month, excluding later/expired/cancelled", async () => {
    const today = new Date(`${localDate(new Date(), "Asia/Taipei")}T00:00:00Z`),
      end = monthAfter(today);
    const existing = await prisma.membership.findFirstOrThrow({
      where: { tenantId: w.tenantId, memberId },
    });
    await prisma.membership.update({
      where: { id: existing.id },
      data: { contractEnd: end },
    });
    for (const [offset, status] of [
      [-1, "ACTIVE"],
      [1, "ACTIVE"],
      [0, "CANCELLED"],
    ] as const) {
      await prisma.membership.create({
        data: {
          tenantId: w.tenantId,
          memberId,
          passPlanId: otherPlanId,
          contractStart: today,
          contractEnd:
            offset === -1
              ? new Date(today.getTime() - 86400000)
              : new Date(end.getTime() + offset * 86400000),
          billingMode: "MANUAL",
          status,
        },
      });
    }
    const r = (await api(app, "GET", path, sales)).body;
    expect(r.renewals.filter((x: any) => x.memberId === memberId)).toHaveLength(
      1,
    );
    expect((await api(app, "GET", path, peer)).body.renewals).toHaveLength(0);
    expect(
      monthAfter(new Date("2027-01-31T00:00:00Z")).toISOString().slice(0, 10),
    ).toBe("2027-02-28");
  });
  it("allows a legacy POS customer to acquire a service/renewal tracking file", async () => {
    const member = await prisma.member.create({
      data: {
        tenantId: w.tenantId,
        name: "既有測試客戶",
        phone: String(++phone),
      },
    });
    await prisma.sale.create({
      data: {
        tenantId: w.tenantId,
        branchId: w.branchId,
        memberId: member.id,
        staffId: sales.staffId,
        subtotal: 1000,
        total: 1000,
        paymentMethod: "CASH",
        idempotencyKey: randomUUID(),
      },
    });
    expect(
      (await api(app, "POST", `${path}/customers/${member.id}/tracking`, peer))
        .status,
    ).toBe(404);
    const r = await api(
      app,
      "POST",
      `${path}/customers/${member.id}/tracking`,
      sales,
    );
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("CONVERTED");
    expect(r.body.memberId).toBe(member.id);
    expect(
      (
        await api(app, "PATCH", `${path}/leads/${r.body.id}`, sales, {
          note: "續約聯繫",
          followUpAt: new Date().toISOString(),
        })
      ).status,
    ).toBe(200);
  });
  it("manager metrics use branch data; file and contract access reject other tenants", async () => {
    const r = (await api(app, "GET", path, boss)).body;
    expect(r.manager).toBe(true);
    expect(r.metrics.signed).toBe(2);
    expect(Number(r.metrics.revenue)).toBe(1000);
    expect(r.metrics.renewals).toBe(1);
    expect(r.metrics.trend.days).toHaveLength(30);
    expect(r.metrics.trend.timezone).toBe('Asia/Taipei');
    expect(r.metrics.trend.days.at(-1).visits).toBe(r.metrics.visits);
    expect(r.metrics.trend.days.reduce((sum: number, day: { revenue: string }) => sum + Number(day.revenue), 0)).toBe(1000);
    expect(
      (
        await api(
          app,
          "GET",
          `/sales/branches/${other.branchId}/agreements/${agreementId}`,
          { tenantId: other.tenantId, staffId: other.staffId },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api(
          app,
          "GET",
          `/sales/branches/${other.branchId}/attachments/${fileId}`,
          { tenantId: other.tenantId, staffId: other.staffId },
        )
      ).status,
    ).toBe(404);
  });
  it('restricts uncontacted intake to managers and keeps source labels validated', async () => {
    const input = { name: '未聯絡測試', phone: String(++phone), intake: true, source: 'WI' };
    expect((await api(app, 'POST', `${path}/leads`, sales, input)).status).toBe(403);
    expect((await api(app, 'POST', `${path}/leads`, boss, { ...input, source: 'INVALID' })).status).toBe(400);
    const made = await api(app, 'POST', `${path}/leads`, boss, input);
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect(made.body).toMatchObject({ source: 'WI', intake: true, contactedAt: null, ownerId: boss.staffId });
    const managerRows = (await api(app, 'GET', path, boss)).body.leads;
    expect(managerRows.find((l: any) => l.id === id).source).toBe('WI');
    expect((await api(app, 'GET', path, sales)).body.leads.some((l: any) => l.id === id)).toBe(false);
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, sales, { source: 'BR' })).status).toBe(404);
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { status: 'FOLLOWING' })).body.code).toBe('LEAD_NOT_CONTACTED');
    expect((await api(app, 'POST', `${path}/agreements/preview`, boss, { leadId: id, planId })).body.code).toBe('LEAD_NOT_CONTACTED');
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { ownerId: sales.staffId })).body.code).toBe('ASSIGNMENT_NOT_AVAILABLE');
    for (const source of ['STORE', 'WI', 'BR', 'OTHER']) {
      expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { source })).status).toBe(200);
      expect((await prisma.salesLead.findUniqueOrThrow({ where: { id } })).source).toBe(source);
    }
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { source: 'bad' })).status).toBe(400);
    const before = Date.now();
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { contacted: true, note: '首次聯絡', source: 'BR' })).status).toBe(200);
    const result = await prisma.salesLead.findUniqueOrThrow({ where: { id } });
    expect(result.contactedAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(result).toMatchObject({ intake: true, source: 'BR', note: '首次聯絡', status: 'UNBOOKED', ownerId: boss.staffId });
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { contacted: true })).status).toBe(409);
    expect((await api(app, 'PATCH', `${path}/leads/${id}`, boss, { status: 'FOLLOWING' })).status).toBe(200);
  });
  it('saves independent contact notes/outcomes and next steps atomically', async () => {
    const lead = await newLead();
    const followUpAt = '2026-11-01T02:00:00.000Z';
    const first = await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales, {
      note: '願意下週再談', outcome: 'CONNECTED', status: 'FOLLOWING', followUpAt,
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ note: '願意下週再談', outcome: 'CONNECTED', staffName: 'seller' });
    const second = await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales, { note: '本次未接', outcome: 'NO_ANSWER' });
    expect(second.status).toBe(201);
    const row = (await api(app, 'GET', path, sales)).body.leads.find((l: any) => l.id === lead.id);
    expect(row).toMatchObject({ status: 'FOLLOWING', followUpAt, note: '測試名單' });
    expect(row.contacts).toHaveLength(2);
    expect(row.contacts.find((c: any) => c.id === first.body.id).note).toBe('願意下週再談');
    expect((await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales, { outcome: 'INVALID' })).status).toBe(400);
    expect((await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales, { status: 'CONVERTED' })).status).toBe(400);
    expect(await prisma.salesLeadContact.count({ where: { leadId: lead.id } })).toBe(2);
  });
  it('logs every contact attempt with server time and staff, without implying connection or changing status', async () => {
    const lead = await newLead();
    const before = Date.now();
    for (let n = 0; n < 2; n++) {
      const r = await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales, { contactedAt: '2000-01-01', staffName: 'fake' });
      expect(r.status).toBe(201);
      expect(new Date(r.body.contactedAt).getTime()).toBeGreaterThanOrEqual(before);
      expect(r.body.staffName).toBe('seller');
    }
    const row = (await api(app, 'GET', path, sales)).body.leads.find((l: any) => l.id === lead.id);
    expect(row.contacts).toHaveLength(2);
    expect(row.status).toBe('UNBOOKED');
    expect(row.contactedAt).toBeNull();
    expect((await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, peer)).status).toBe(404);
    expect((await api(app, 'POST', `/sales/branches/${other.branchId}/leads/${lead.id}/contacts`, { tenantId: other.tenantId, staffId: other.staffId })).status).toBe(404);
    await api(app, 'PATCH', `${path}/leads/${lead.id}`, sales, { status: 'UNVISITED' });
    expect((await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales)).body.code).toBe('CONTACT_STATUS_CHANGED');
    expect(await prisma.salesLeadContact.count({ where: { leadId: lead.id } })).toBe(2);
    await api(app, 'PATCH', `${path}/leads/${lead.id}`, sales, { status: 'FOLLOWING' });
    expect((await api(app, 'POST', `${path}/leads/${lead.id}/contacts`, sales)).status).toBe(201);
    expect(await prisma.salesLeadContact.count({ where: { leadId: lead.id } })).toBe(3);
  });
});
