import { Injectable } from "@nestjs/common";
import { Prisma, SalesLeadSource } from "@prisma/client";
import { PrismaService, TX_OPTIONS } from "../prisma/prisma.service";
import {
  AppError,
  badRequest,
  conflict,
  notFound,
  requireUuid,
} from "../common/errors";
import {
  requirePermission,
  requireStaffBranch,
  staffCan,
} from "../common/permissions";
import { addDays, localDate, zonedInstant } from "../common/time";
import { operatingTrend } from './operating-trend';
import { renderContract } from '../contracts/contract-template';

type Input = Record<string, unknown>;
function leadSource(value: unknown): SalesLeadSource {
  if (typeof value !== 'string' || !Object.values(SalesLeadSource).includes(value as SalesLeadSource))
    throw badRequest('INVALID_LEAD_SOURCE', '來源請選擇店內名單、wi、Br 或其他。');
  return value as SalesLeadSource;
}
function str(v: unknown, max = 200, required = true): string {
  if (typeof v !== "string" || v.trim().length > max || (required && !v.trim()))
    throw badRequest("INVALID_INPUT", "請填寫有效的資料，並確認字數上限。");
  return v.trim();
}
function date(v: unknown): Date | null {
  if (!v) return null;
  if (typeof v !== "string" || !Number.isFinite(Date.parse(v)))
    throw badRequest("INVALID_DATE", "日期格式不正確。");
  return new Date(v);
}
export function monthAfter(d: Date, n = 1) {
  const r = new Date(d);
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n);
  const last = new Date(
    Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0),
  ).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), last));
  return r;
}
function signature(v: unknown): number[][][] {
  if (!Array.isArray(v) || !v.length || v.length > 100)
    throw badRequest("SIGNATURE_REQUIRED", "請在簽名區親筆簽名。");
  let count = 0,
    distance = 0;
  for (const stroke of v) {
    if (!Array.isArray(stroke) || stroke.length < 2)
      throw badRequest("INVALID_SIGNATURE", "簽名筆跡不足。");
    for (let i = 0; i < stroke.length; i++) {
      const p = stroke[i];
      count++;
      if (
        !Array.isArray(p) ||
        p.length !== 2 ||
        p.some(
          (x) => typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 1,
        )
      )
        throw badRequest("INVALID_SIGNATURE");
      if (i)
        distance += Math.hypot(
          p[0] - stroke[i - 1][0],
          p[1] - stroke[i - 1][1],
        );
    }
  }
  if (count > 5000 || distance < 0.15)
    throw badRequest("INVALID_SIGNATURE", "請提供完整簽名。");
  return v;
}

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService) {}
  private async access(tenantId: string, staffId: string, branchId: string) {
    requireUuid(branchId, "branchId");
    await requirePermission(
      this.prisma.db,
      tenantId,
      staffId,
      "sales.workspace",
    );
    await requireStaffBranch(this.prisma.db, tenantId, staffId, branchId);
    return staffCan(this.prisma.db, tenantId, staffId, "sales.approve");
  }
  private async lead(
    tenantId: string,
    staffId: string,
    branchId: string,
    id: string,
  ) {
    requireUuid(id, "leadId");
    const manager = await this.access(tenantId, staffId, branchId);
    const lead = await this.prisma.db.salesLead.findFirst({
      where: {
        tenantId,
        branchId,
        id,
        ...(!manager ? { ownerId: staffId, OR: [{ intake: false }, { contactedAt: { not: null } }] } : {}),
      },
    });
    if (!lead)
      throw notFound("LEAD_NOT_FOUND", "找不到名單，或沒有此名單的權限。");
    return lead;
  }
  async workspace(tenantId: string, staffId: string, branchId: string) {
    const db = this.prisma.db;
    const manager = await this.access(tenantId, staffId, branchId);
    const snapshotAt = new Date();
    const [me, branch, plans, leads, requests, legacySales] = await Promise.all(
      [
        db.staff.findFirstOrThrow({
          where: { tenantId, id: staffId },
          select: { id: true, name: true, role: { select: { name: true } } },
        }),
        db.branch.findFirstOrThrow({
          where: { tenantId, id: branchId },
          select: { name: true, timezone: true },
        }),
        db.passPlan.findMany({
          where: { tenantId, active: true },
          orderBy: { monthlyPrice: "asc" },
          include: {
            entitlements: { include: { category: { select: { name: true } } } },
            contracts: { orderBy: { version: "desc" }, take: 1 },
          },
        }),
        db.salesLead.findMany({
          where: {
            tenantId,
            branchId,
            ...(!manager ? { ownerId: staffId, OR: [{ intake: false }, { contactedAt: { not: null } }] } : {}),
          },
          orderBy: { updatedAt: "desc" },
          include: {
            visits: { orderBy: { visitedAt: "desc" } },
            contacts: { orderBy: { contactedAt: 'desc' }, select: { id: true, contactedAt: true, staffName: true, note: true, outcome: true } },
            attachments: {
              select: {
                id: true,
                kind: true,
                name: true,
                mime: true,
                createdAt: true,
              },
            },
            contract: {
              select: {
                id: true,
                signedAt: true,
                agreedPrice: true,
                planName: true,
              },
            },
          },
        }),
        db.salesToRequest.findMany({
          where: {
            tenantId,
            branchId,
            ...(!manager ? { requesterId: staffId } : {}),
          },
          orderBy: { createdAt: "desc" },
          include: { lead: { select: { name: true } } },
        }),
        db.sale.findMany({
          where: {
            tenantId,
            branchId,
            memberId: { not: null },
            ...(!manager ? { staffId } : {}),
          },
          select: { memberId: true },
          distinct: ["memberId"],
        }),
      ],
    );
    const memberIds = [
      ...new Set(
        [
          ...leads.map((l) => l.memberId),
          ...legacySales.map((s) => s.memberId),
        ].filter((x): x is string => !!x),
      ),
    ];
    const customers = await db.member.findMany({
      where: { tenantId, id: { in: memberIds } },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        status: true,
        memberships: { include: { passPlan: { select: { name: true } } } },
      },
      orderBy: { name: "asc" },
    });
    const timezone = branch.timezone ?? "Asia/Taipei";
    const today = new Date(`${localDate(snapshotAt, timezone)}T00:00:00Z`);
    const until = monthAfter(today);
    const renewals = customers.flatMap((c) =>
      c.memberships
        .filter(
          (m) =>
            ["ACTIVE", "PAUSED"].includes(m.status) &&
            m.contractEnd &&
            m.contractEnd >= today &&
            m.contractEnd <= until,
        )
        .map((m) => ({
          memberId: c.id,
          name: c.name,
          phone: c.phone,
          planName: m.passPlan.name,
          endAt: m.contractEnd,
        })),
    );
    renewals.sort((a, b) => a.endAt!.getTime() - b.endAt!.getTime());
    let metrics = null;
    if (manager) {
      const start = zonedInstant(
        localDate(snapshotAt, timezone),
        "00:00",
        timezone,
      );
      const month = zonedInstant(
        localDate(snapshotAt, timezone).slice(0, 7) + "-01",
        "00:00",
        timezone,
      );
      const trendStart = zonedInstant(addDays(today, -29).toISOString().slice(0, 10), '00:00', timezone);
      const [inside, visits, revenue, signed, sessions, appointments, trendVisits, trendSales] =
        await Promise.all([
          db.visit.count({
            where: {
              tenantId,
              branchId,
              exitedAt: null,
              enteredAt: { gt: new Date(snapshotAt.getTime() - 4 * 3600000), lte: snapshotAt },
            },
          }),
          db.visit.count({
            where: { tenantId, branchId, enteredAt: { gte: start, lte: snapshotAt } },
          }),
          db.sale.aggregate({
            where: { tenantId, branchId, createdAt: { gte: month, lte: snapshotAt } },
            _sum: { total: true },
          }),
          db.salesAgreement.count({
            where: { tenantId, branchId, signedAt: { gte: month, lte: snapshotAt } },
          }),
          db.session.count({
            where: {
              tenantId,
              branchId,
              status: "NORMAL",
              startAt: { gte: start, lt: new Date(start.getTime() + 86400000) },
            },
          }),
          db.salesLeadVisit.count({
            where: { tenantId, visitedAt: { gte: start, lte: snapshotAt }, lead: { branchId } },
          }),
          db.visit.findMany({ where: { tenantId, branchId, enteredAt: { gte: trendStart, lte: snapshotAt } }, select: { enteredAt: true } }),
          db.sale.findMany({ where: { tenantId, branchId, createdAt: { gte: trendStart, lte: snapshotAt } }, select: { createdAt: true, total: true } }),
        ]);
      metrics = {
        inside,
        visits,
        revenue: revenue._sum.total ?? 0,
        signed,
        sessions,
        appointments,
        pending: requests.filter((r) => r.status === "PENDING").length,
        renewals: renewals.length,
        trend: operatingTrend(snapshotAt, timezone, trendVisits, trendSales),
      };
    }
    return {
      me,
      branch,
      manager,
      plans: plans.map(({ contracts, ...p }) => ({
        ...p,
        terms: contracts[0] ?? null,
      })),
      leads,
      requests,
      customers,
      renewals,
      metrics,
      refreshedAt: snapshotAt,
    };
  }
  async trackCustomer(t: string, s: string, b: string, memberId: string) {
    const manager = await this.access(t, s, b);
    requireUuid(memberId, "memberId");
    const db = this.prisma.db;
    const sale = await db.sale.findFirst({
      where: {
        tenantId: t,
        branchId: b,
        memberId,
        ...(!manager ? { staffId: s } : {}),
      },
    });
    if (!sale)
      throw notFound("CUSTOMER_NOT_FOUND", "沒有此成交客戶的服務權限。");
    const member = await db.member.findFirstOrThrow({
      where: { tenantId: t, id: memberId },
    });
    const existing = await db.salesLead.findFirst({
      where: { tenantId: t, branchId: b, phone: member.phone },
    });
    if (existing) {
      if (!manager && existing.ownerId !== s)
        throw new AppError(403, "FORBIDDEN", "此客戶已有其他負責專員。");
      if (existing.status !== "CONVERTED")
        throw conflict(
          "ACTIVE_LEAD_EXISTS",
          "已有同電話未成交名單，請由主管確認後處理。",
        );
      return existing;
    }
    return db.salesLead.create({
      data: {
        tenantId: t,
        branchId: b,
        ownerId: s,
        memberId,
        name: member.name,
        phone: member.phone,
        email: member.email,
        status: "CONVERTED",
        note: "由既有 POS 成交紀錄建立服務追蹤檔案。",
      },
    });
  }
  async createLead(t: string, s: string, b: string, input: Input) {
    const manager = await this.access(t, s, b);
    if (input.intake !== undefined && typeof input.intake !== 'boolean') throw badRequest('INVALID_INPUT');
    if (input.intake && !manager) throw new AppError(403, 'FORBIDDEN', '新名單管理僅限主管。');
    if (input.ownerId !== undefined) throw badRequest('ASSIGNMENT_NOT_AVAILABLE', '分配規則待補，目前尚未開放分配。');
    const name = str(input.name, 80),
      phone = str(input.phone, 30).replace(/[\s()-]/g, "");
    if (!/^\+?\d{7,15}$/.test(phone))
      throw badRequest("INVALID_PHONE", "請填寫有效電話號碼。");
    const email = str(input.email ?? "", 200, false) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw badRequest("INVALID_EMAIL");
    try {
      return await this.prisma.db.salesLead.create({
        data: {
          tenantId: t,
          branchId: b,
          ownerId: s,
          name,
          phone,
          email,
          note: str(input.note ?? "", 3000, false),
          source: leadSource(input.source ?? 'OTHER'),
          intake: input.intake === true,
        },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002"
      )
        throw conflict(
          "DUPLICATE_LEAD",
          "此電話已在本館名單，請搜尋既有紀錄或洽主管。",
        );
      throw e;
    }
  }
  async updateLead(t: string, s: string, b: string, id: string, input: Input) {
    const lead = await this.lead(t, s, b, id);
    if (input.ownerId !== undefined || input.intake !== undefined) throw badRequest('ASSIGNMENT_NOT_AVAILABLE', '分配規則待補，目前尚未開放分配。');
    if (input.contacted !== undefined) {
      await requirePermission(this.prisma.db, t, s, 'sales.approve');
      if (input.contacted !== true || !lead.intake) throw badRequest('INVALID_INPUT');
    }
    if (lead.intake && !lead.contactedAt && input.contacted !== true && (input.status !== undefined || input.followUpAt !== undefined))
      throw conflict('LEAD_NOT_CONTACTED', '請先確認已聯絡，再進入談單追蹤。');
    if (
      input.status !== undefined &&
      !["UNBOOKED", "UNVISITED", "FOLLOWING"].includes(input.status as string)
    )
      throw badRequest("INVALID_STATUS", "成交請透過合約簽署完成。");
    const data: Prisma.SalesLeadUpdateManyMutationInput = {};
    const editingIdentity = ['name', 'phone', 'email'].some(key => input[key] !== undefined);
    if (input.name !== undefined) data.name = str(input.name, 80);
    if (input.phone !== undefined) {
      const phone = str(input.phone, 30).replace(/[\s()-]/g, '');
      if (!/^\+?\d{7,15}$/.test(phone)) throw badRequest('INVALID_PHONE', '請填寫有效電話號碼。');
      data.phone = phone;
    }
    if (input.email !== undefined) {
      const email = str(input.email, 200, false) || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('INVALID_EMAIL');
      data.email = email;
    }
    if (input.source !== undefined) data.source = leadSource(input.source);
    if (input.contacted === true && !lead.contactedAt) data.contactedAt = new Date();
    if (input.note !== undefined) data.note = str(input.note, 3000, false);
    if (input.followUpAt !== undefined)
      data.followUpAt = date(input.followUpAt);
    if (input.status !== undefined)
      data.status = input.status as "UNBOOKED" | "UNVISITED" | "FOLLOWING";
    const changed = await this.prisma.db.salesLead.updateMany({
      where: {
        tenantId: t,
        id,
        ...(input.contacted === true ? { intake: true, contactedAt: null } : {}),
        ...(input.status || editingIdentity ? { status: { not: "CONVERTED" as const } } : {}),
      },
      data,
    }).catch(e => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('DUPLICATE_LEAD', '此電話已在本館名單，請檢查既有資料。');
      throw e;
    });
    if (!changed.count && input.contacted === true) throw conflict('LEAD_ALREADY_CONTACTED', '此名單已標記聯絡，請重新整理。');
    if (!changed.count)
      throw conflict("ALREADY_CONVERTED", "此名單已成交，不能退回未成交狀態。");
    return { ok: true };
  }
  async contact(t: string, s: string, b: string, id: string, input: Input = {}) {
    const lead = await this.lead(t, s, b, id);
    const note = str(input.note ?? '', 3000, false);
    const outcome = input.outcome ?? 'NOT_RECORDED';
    if (!['NOT_RECORDED', 'NO_ANSWER', 'CONNECTED', 'CALL_BACK'].includes(outcome as string)) throw badRequest('INVALID_CONTACT_OUTCOME');
    if (input.status !== undefined && !['UNBOOKED', 'UNVISITED', 'FOLLOWING'].includes(input.status as string)) throw badRequest('INVALID_STATUS');
    if (lead.intake && !lead.contactedAt && (input.status !== undefined || input.followUpAt !== undefined)) throw conflict('LEAD_NOT_CONTACTED');
    const next: Prisma.SalesLeadUpdateManyMutationInput = { updatedAt: new Date() };
    if (input.status !== undefined) next.status = input.status as 'UNBOOKED' | 'UNVISITED' | 'FOLLOWING';
    if (input.followUpAt !== undefined) next.followUpAt = date(input.followUpAt);
    return this.prisma.db.$transaction(async tx => {
      // Serialize against conversion/status changes; the server supplies the event time.
      const locked = await tx.salesLead.updateMany({ where: { tenantId: t, branchId: b, id, status: { in: ['UNBOOKED', 'FOLLOWING'] } }, data: next });
      if (!locked.count) throw conflict('CONTACT_STATUS_CHANGED', '名單已不屬於未預約或追蹤中，請重新整理。');
      const staff = await tx.staff.findFirstOrThrow({ where: { tenantId: t, id: s }, select: { name: true } });
      return tx.salesLeadContact.create({ data: { tenantId: t, leadId: id, staffId: s, staffName: staff.name, note, outcome: outcome as string } });
    }, TX_OPTIONS);
  }
  async visit(t: string, s: string, b: string, id: string, input: Input) {
    const lead = await this.lead(t, s, b, id);
    if (lead.intake && !lead.contactedAt) throw conflict('LEAD_NOT_CONTACTED', '請先確認已聯絡，再登記參觀。');
    return this.prisma.db.salesLeadVisit.create({
      data: {
        tenantId: t,
        leadId: id,
        staffId: s,
        note: str(input.note, 1000),
        visitedAt: date(input.visitedAt) ?? new Date(),
      },
    });
  }
  async attach(t: string, s: string, b: string, id: string, input: Input) {
    await this.lead(t, s, b, id);
    if (!["GFP", "INBODY"].includes(input.kind as string))
      throw badRequest("INVALID_FILE_KIND");
    const encoded = str(input.base64, 2800000);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      throw badRequest("INVALID_FILE");
    const data = Buffer.from(encoded, "base64");
    if (data.length > 2 * 1024 * 1024 || data.length < 8)
      throw badRequest(
        "FILE_TOO_LARGE",
        "檔案須為 2 MB 以內的 PDF、PNG 或 JPEG。",
      );
    const mime =
      data.subarray(0, 5).toString() === "%PDF-"
        ? "application/pdf"
        : data
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? "image/png"
          : data[0] === 255 && data[1] === 216 && data[2] === 255
            ? "image/jpeg"
            : null;
    if (!mime)
      throw badRequest("UNSUPPORTED_FILE", "只接受 PDF、PNG 或 JPEG 原檔。");
    const name = str(input.name, 180).replace(/[\\/\r\n\x00-\x1f]/g, "_");
    return this.prisma.db.salesAttachment.create({
      data: {
        tenantId: t,
        leadId: id,
        kind: input.kind as string,
        name,
        mime,
        data,
      },
      select: { id: true, name: true },
    });
  }
  async attachment(t: string, s: string, b: string, id: string) {
    requireUuid(id, "attachmentId");
    await this.access(t, s, b);
    const file = await this.prisma.db.salesAttachment.findFirst({
      where: { tenantId: t, id },
    });
    if (!file) throw notFound("FILE_NOT_FOUND");
    await this.lead(t, s, b, file.leadId);
    return file;
  }
  async request(t: string, s: string, b: string, input: Input) {
    const leadId = requireUuid(input.leadId, "leadId"),
      planId = requireUuid(input.planId, "planId");
    const lead = await this.lead(t, s, b, leadId);
    if (lead.intake && !lead.contactedAt) throw conflict('LEAD_NOT_CONTACTED', '請先確認已聯絡，再進入談單追蹤。');
    if (lead.ownerId !== s)
      throw new AppError(403, "FORBIDDEN", "只能為自己負責的名單提出申請。");
    if (lead.status === "CONVERTED") throw conflict("ALREADY_CONVERTED");
    const plan = await this.prisma.db.passPlan.findFirst({
      where: { tenantId: t, id: planId, active: true },
    });
    if (!plan?.monthlyPrice)
      throw badRequest("PLAN_PRICE_UNAVAILABLE", "此方案尚未設定價格。");
    const price = input.offerPrice;
    if (
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      price <= 0 ||
      price >= Number(plan.monthlyPrice) ||
      Math.abs(price * 100 - Math.round(price * 100)) > 0.00001
    )
      throw badRequest(
        "INVALID_PRICE",
        "申請價格須大於零、低於原價，最多兩位小數。",
      );
    return this.prisma.db.salesToRequest.create({
      data: {
        tenantId: t,
        branchId: b,
        leadId,
        requesterId: s,
        planId,
        planName: plan.name,
        listPrice: plan.monthlyPrice,
        offerPrice: price,
        reason: str(input.reason, 2000),
      },
    });
  }
  async review(t: string, s: string, b: string, id: string, input: Input) {
    await this.access(t, s, b);
    await requirePermission(this.prisma.db, t, s, "sales.approve");
    requireUuid(id, "requestId");
    if (!["APPROVED", "REJECTED"].includes(input.status as string))
      throw badRequest("INVALID_STATUS");
    const req = await this.prisma.db.salesToRequest.findFirst({
      where: { tenantId: t, branchId: b, id },
    });
    if (!req) throw notFound("REQUEST_NOT_FOUND");
    if (req.requesterId === s)
      throw new AppError(403, "SELF_APPROVAL", "不能審核自己提出的 TO 申請。");
    const reply = str(input.reply, 2000);
    const updated = await this.prisma.db.salesToRequest.updateMany({
      where: {
        tenantId: t,
        branchId: b,
        id,
        status: "PENDING",
        lead: { status: { not: "CONVERTED" } },
      },
      data: {
        status: input.status as "APPROVED" | "REJECTED",
        reply,
        reviewerId: s,
        reviewedAt: new Date(),
      },
    });
    if (!updated.count)
      throw conflict(
        "ALREADY_REVIEWED",
        "申請已處理或名單已成交，請重新整理。",
      );
    return { ok: true };
  }
  async read(t: string, s: string, b: string, id: string) {
    await this.access(t, s, b);
    requireUuid(id, "requestId");
    await this.prisma.db.salesToRequest.updateMany({
      where: {
        tenantId: t,
        branchId: b,
        id,
        requesterId: s,
        status: { not: "PENDING" },
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }
  async preview(t: string, s: string, b: string, input: Input) {
    const leadId = requireUuid(input.leadId, 'leadId');
    const planId = requireUuid(input.planId, 'planId');
    const lead = await this.lead(t, s, b, leadId);
    if (lead.intake && !lead.contactedAt) throw conflict('LEAD_NOT_CONTACTED', '請先確認已聯絡，再生成合約。');
    if (lead.ownerId !== s) throw new AppError(403, 'FORBIDDEN', '請由此名單負責專員生成合約。');
    if (lead.status === 'CONVERTED') throw conflict('ALREADY_CONVERTED');
    return this.prisma.db.$transaction(async tx => {
      const plan = await tx.passPlan.findFirst({ where: { tenantId: t, id: planId, active: true } });
      if (!plan || plan.monthlyPrice === null) throw badRequest('PLAN_PRICE_UNAVAILABLE');
      const terms = await tx.contractVersion.findFirst({ where: { tenantId: t, passPlanId: planId }, orderBy: { version: 'desc' } });
      if (!terms || terms.id !== input.versionId) throw conflict('TERMS_CHANGED', '條款已變更，請重新確認方案。');
      let price = plan.monthlyPrice;
      const requestId = input.toRequestId ? requireUuid(input.toRequestId, 'toRequestId') : null;
      if (requestId) {
        const offer = await tx.salesToRequest.findFirst({ where: { tenantId: t, branchId: b, id: requestId, leadId, planId, requesterId: s, status: 'APPROVED' } });
        if (!offer || !offer.listPrice.equals(plan.monthlyPrice)) throw conflict('OFFER_NOT_APPROVED', '優惠已失效，請重新確認。');
        price = offer.offerPrice;
      }
      if (typeof input.expectedPrice !== 'number' || !price.equals(input.expectedPrice)) throw conflict('PRICE_CHANGED', '價格已變動，請重新確認。');
      const branch = await tx.branch.findFirstOrThrow({ where: { tenantId: t, id: b } });
      const start = new Date(`${localDate(new Date(), branch.timezone ?? 'Asia/Taipei')}T00:00:00Z`);
      const end = plan.contractMonths ? new Date(monthAfter(start, plan.contractMonths).getTime() - 86400000) : null;
      return renderContract({ scope: [t, s, b, leadId, planId, requestId ?? ''], versionId: terms.id, version: terms.version, title: terms.title, body: terms.body,
        name: lead.name, phone: lead.phone, planName: plan.name, months: plan.contractMonths, price: price.toString(),
        total: plan.contractMonths ? price.mul(plan.contractMonths).toString() : null,
        start: start.toISOString().slice(0, 10), end: end?.toISOString().slice(0, 10) ?? null });
    }, TX_OPTIONS);
  }
  async sign(t: string, s: string, b: string, input: Input) {
    const leadId = requireUuid(input.leadId, "leadId"),
      planId = requireUuid(input.planId, "planId"),
      versionId = requireUuid(input.versionId, "versionId");
    const lead = await this.lead(t, s, b, leadId);
    if (lead.intake && !lead.contactedAt) throw conflict('LEAD_NOT_CONTACTED', '請先確認已聯絡，再簽署合約。');
    if (lead.ownerId !== s)
      throw new AppError(403, "FORBIDDEN", "簽約須由負責此名單的專員操作。");
    if (input.consent !== true)
      throw badRequest("CONSENT_REQUIRED", "請閱讀並同意合約條款。");
    const strokes = signature(input.signature),
      signerName = str(input.signerName, 80);
    if (signerName !== lead.name)
      throw badRequest("SIGNER_MISMATCH", "簽署人姓名須與名單姓名一致。");
    const requestId = input.toRequestId
      ? requireUuid(input.toRequestId, "toRequestId")
      : null;
    return this.prisma.db.$transaction(async (tx) => {
      // Compare-and-set prevents two submissions from converting the same lead.
      const locked = await tx.salesLead.updateMany({
        where: { tenantId: t, id: leadId, status: { not: "CONVERTED" } },
        data: { status: "CONVERTED" },
      });
      if (!locked.count)
        throw conflict("ALREADY_CONVERTED", "此名單已簽約，請至服務客戶檢視。");
      const currentLead = await tx.salesLead.findFirstOrThrow({ where: { tenantId: t, id: leadId } });
      if (currentLead.ownerId !== s || currentLead.name !== signerName || currentLead.phone !== lead.phone)
        throw conflict('CONTRACT_CHANGED', '名單資料已變更，請重新生成合約並簽署。');
      const plan = await tx.passPlan.findFirst({
        where: { tenantId: t, id: planId, active: true },
      });
      if (!plan || plan.monthlyPrice === null)
        throw badRequest("PLAN_PRICE_UNAVAILABLE");
      const terms = await tx.contractVersion.findFirst({
        where: { tenantId: t, passPlanId: planId },
        orderBy: { version: "desc" },
      });
      if (!terms || terms.id !== versionId)
        throw conflict(
          "TERMS_CHANGED",
          "合約版本已更新或尚未發布，請重新閱讀後簽署。",
        );
      let agreedPrice = plan.monthlyPrice;
      if (requestId) {
        const req = await tx.salesToRequest.findFirst({
          where: {
            tenantId: t,
            branchId: b,
            id: requestId,
            leadId,
            planId,
            requesterId: s,
            status: "APPROVED",
          },
        });
        if (!req || !req.listPrice.equals(plan.monthlyPrice))
          throw conflict(
            "OFFER_NOT_APPROVED",
            "此優惠尚未核准、已使用，或方案價格已變動。",
          );
        const used = await tx.salesToRequest.updateMany({
          where: { tenantId: t, id: requestId, status: "APPROVED" },
          data: { status: "USED" },
        });
        if (!used.count) throw conflict("OFFER_ALREADY_USED");
        agreedPrice = req.offerPrice;
      }
      if (
        typeof input.expectedPrice !== "number" ||
        !agreedPrice.equals(input.expectedPrice)
      )
        throw conflict("PRICE_CHANGED", "簽約價格已變動，請重新確認。");
      const member = await tx.member.upsert({
        where: {
          tenantId: t,
          tenantId_phone: { tenantId: t, phone: lead.phone },
        },
        create: {
          tenantId: t,
          name: lead.name,
          phone: lead.phone,
          email: lead.email,
        },
        update: {},
      });
      if (member.name !== lead.name || member.status !== "ACTIVE")
        throw conflict(
          "MEMBER_REVIEW_REQUIRED",
          "此電話已有不同姓名或停用會員，請由櫃台確認會員資料。",
        );
      const branch = await tx.branch.findFirstOrThrow({
        where: { tenantId: t, id: b },
      });
      const start = new Date(
        `${localDate(new Date(), branch.timezone ?? "Asia/Taipei")}T00:00:00Z`,
      );
      const end = plan.contractMonths
        ? new Date(monthAfter(start, plan.contractMonths).getTime() - 86400000)
        : null;
      const document = renderContract({ scope: [t, s, b, leadId, planId, requestId ?? ''], versionId: terms.id, version: terms.version, title: terms.title, body: terms.body,
        name: currentLead.name, phone: currentLead.phone, planName: plan.name, months: plan.contractMonths, price: agreedPrice.toString(),
        total: plan.contractMonths ? agreedPrice.mul(plan.contractMonths).toString() : null,
        start: start.toISOString().slice(0, 10), end: end?.toISOString().slice(0, 10) ?? null });
      if (input.documentDigest !== document.digest)
        throw conflict('CONTRACT_CHANGED', '請先生成合約；若價格、週期、日期或條款已變更，請重新生成並簽署。');
      const membership = await tx.membership.create({
        data: {
          tenantId: t,
          memberId: member.id,
          passPlanId: planId,
          contractStart: start,
          contractEnd: end,
          billingMode: plan.billingMode,
          agreedMonthlyPrice: agreedPrice,
          contractVersionId: terms.id,
          contractSignedAt: new Date(),
        },
      });
      const agreement = await tx.salesAgreement.create({
        data: {
          tenantId: t,
          branchId: b,
          leadId,
          staffId: s,
          memberId: member.id,
          membershipId: membership.id,
          planId,
          planName: plan.name,
          contractVersionId: terms.id,
          title: document.title,
          terms: document.body,
          listPrice: plan.monthlyPrice,
          agreedPrice,
          signerName,
          signature: strokes,
          toRequestId: requestId,
        },
      });
      await tx.salesLead.update({
        where: { tenantId: t, id: leadId },
        data: { memberId: member.id },
      });
      // Other requests remain in the audit trail but no longer offer a usable discount.
      await tx.salesToRequest.updateMany({
        where: { tenantId: t, leadId, status: { in: ["PENDING", "APPROVED"] } },
        data: {
          status: "REJECTED",
          reply: "名單已完成簽約，此申請自動結案。",
          reviewedAt: new Date(),
        },
      });
      return { id: agreement.id, memberId: member.id };
    }, TX_OPTIONS);
  }
  async agreement(t: string, s: string, b: string, id: string) {
    requireUuid(id, "agreementId");
    await this.access(t, s, b);
    const record = await this.prisma.db.salesAgreement.findFirst({
      where: { tenantId: t, branchId: b, id },
    });
    if (!record) throw notFound("AGREEMENT_NOT_FOUND");
    await this.lead(t, s, b, record.leadId);
    return record;
  }
}
