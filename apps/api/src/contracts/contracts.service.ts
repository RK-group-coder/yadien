import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppError, badRequest, conflict, notFound } from '../common/errors';
import { dateOnly } from '../common/time';
import { CONTRACT_FIELDS, validateContractFields } from './contract-template';

/** Contract administrators and sales managers may publish; sales specialists cannot. */
const MANAGE = ['*', 'contracts.manage', 'sales.approve'];
const TITLE_MAX = 80;
const BODY_MAX = 20_000;

const VERSION_SELECT = {
  id: true,
  passPlanId: true,
  version: true,
  title: true,
  body: true,
  publishedAt: true,
  publishedBy: { select: { name: true } },
} satisfies Prisma.ContractVersionSelect;
type VersionRow = Prisma.ContractVersionGetPayload<{ select: typeof VERSION_SELECT }>;

export interface PublishInput {
  passPlanId: string | null;
  title: string;
  body: string;
}

/**
 * 合約：versioned contract terms. Publishing never edits a row — it inserts version + 1 for the scope
 * (one pass plan, or the general member rules when passPlanId is null), so members keep the exact
 * text they signed while new sign-ups get the latest.
 */
@Injectable()
export class ContractsService {
  constructor(private readonly prisma: PrismaService) {}

  static parsePublishInput(body: any): PublishInput {
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const text = typeof body?.body === 'string' ? body.body.replace(/\r\n/g, '\n').trim() : '';
    if (!title || title.length > TITLE_MAX) throw badRequest('INVALID_INPUT', `title must be 1..${TITLE_MAX} characters`);
    if (!text || text.length > BODY_MAX) throw badRequest('INVALID_INPUT', `body must be 1..${BODY_MAX} characters`);
    const passPlanId = body?.passPlanId ?? null;
    if (passPlanId !== null && typeof passPlanId !== 'string') throw badRequest('INVALID_INPUT', 'passPlanId must be a UUID or null');
    validateContractFields(title + '\n' + text);
    if (!passPlanId && /\{\{/.test(title + text)) throw badRequest('INVALID_CONTRACT_FIELD', '會員規章不支援個別簽約欄位，請在方案合約中使用。');
    return { passPlanId, title, body: text };
  }

  private view(v: VersionRow) {
    return { id: v.id, version: v.version, title: v.title, body: v.body, publishedAt: v.publishedAt, publishedBy: v.publishedBy.name };
  }

  /** Latest version per scope key ('' = general rules). */
  private async latest(tenantId: string, passPlanIds: string[]) {
    const rows = await this.prisma.db.contractVersion.findMany({
      where: { tenantId, OR: [{ passPlanId: null }, { passPlanId: { in: passPlanIds } }] },
      orderBy: { version: 'desc' },
      select: VERSION_SELECT,
    });
    const map = new Map<string, VersionRow>();
    for (const r of rows) if (!map.has(r.passPlanId ?? '')) map.set(r.passPlanId ?? '', r);
    return map;
  }

  // ---------- member ----------

  /**
   * 會員檔案: the member's profile, every membership with the contract terms that apply to it
   * (the signed version when there is a signing record, otherwise the plan's current terms),
   * and the general member rules.
   */
  async profile(tenantId: string, memberId: string) {
    const db = this.prisma.db;
    const [member, memberships, agreements] = await Promise.all([
      db.member.findFirst({ where: { id: memberId, tenantId }, select: { id: true, name: true, phone: true, status: true, createdAt: true } }),
      db.membership.findMany({
        where: { tenantId, memberId },
        orderBy: [{ status: 'asc' }, { contractStart: 'desc' }],
        include: {
          passPlan: { select: { id: true, name: true, code: true, monthlyPrice: true, contractMonths: true } },
          contractVersion: { select: VERSION_SELECT },
        },
      }),
      db.salesAgreement.findMany({
        where: { tenantId, memberId },
        select: { id: true, membershipId: true, title: true, terms: true, signature: true, signerName: true, signedAt: true, planName: true },
      }),
    ]);
    if (!member) throw notFound('MEMBER_NOT_FOUND');
    const latest = await this.latest(tenantId, [...new Set(memberships.map((m) => m.passPlanId))]);
    const general = latest.get('');
    return {
      member: { id: member.id, name: member.name, phone: member.phone, status: member.status, joinedAt: member.createdAt },
      memberships: memberships.map((m) => {
        const current = latest.get(m.passPlanId) ?? null;
        const terms = m.contractVersion ?? current;
        const signed = agreements.find(a => a.membershipId === m.id);
        return {
          id: m.id,
          status: m.status,
          plan: { ...m.passPlan, name: signed?.planName ?? m.passPlan.name, monthlyPrice: m.agreedMonthlyPrice ?? m.passPlan.monthlyPrice },
          contractStart: dateOnly(m.contractStart),
          contractEnd: m.contractEnd ? dateOnly(m.contractEnd) : null,
          billingMode: m.billingMode,
          paidThrough: m.paidThrough ? dateOnly(m.paidThrough) : null,
          signedAt: signed?.signedAt ?? m.contractSignedAt,
          contract: terms ? { ...this.view(terms), ...(signed ? { title: signed.title, body: signed.terms } : {}) } : null,
          signedCopy: signed ? { id: signed.id, signerName: signed.signerName, signature: signed.signature, signedAt: signed.signedAt } : null,
          // a newer version exists than the one signed (it applies to new sign-ups, not this membership)
          newerVersion: m.contractVersion && current && current.version > m.contractVersion.version ? current.version : null,
        };
      }),
      general: general ? this.view(general) : null,
    };
  }

  // ---------- staff ----------

  private async canManage(tenantId: string, staffId: string) {
    const s = await this.prisma.db.staff.findFirst({ where: { id: staffId, tenantId }, select: { role: { select: { permissions: true } } } });
    return !!s?.role.permissions.some((p) => MANAGE.includes(p));
  }

  /** 合約設定: the general rules + every pass plan, each with its current version, history and signed count. */
  async listForStaff(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [plans, versions, signed, canEdit] = await Promise.all([
      db.passPlan.findMany({
        where: { tenantId },
        orderBy: [{ active: 'desc' }, { code: 'asc' }],
        select: { id: true, code: true, name: true, contractMonths: true, monthlyPrice: true, active: true },
      }),
      db.contractVersion.findMany({ where: { tenantId }, orderBy: { version: 'desc' }, select: VERSION_SELECT }),
      db.membership.groupBy({ by: ['contractVersionId'], where: { tenantId, contractVersionId: { not: null } }, _count: { _all: true } }),
      this.canManage(tenantId, staffId),
    ]);
    const signedBy = new Map(signed.map((g) => [g.contractVersionId!, g._count._all]));
    const scope = (passPlanId: string | null) => {
      const vs = versions.filter((v) => v.passPlanId === passPlanId);
      return {
        current: vs[0] ? this.view(vs[0]) : null,
        history: vs.map((v) => ({ id: v.id, version: v.version, title: v.title, publishedAt: v.publishedAt, publishedBy: v.publishedBy.name, signedCount: signedBy.get(v.id) ?? 0 })),
      };
    };
    return {
      canEdit,
      fields: CONTRACT_FIELDS,
      scopes: [{ passPlan: null, ...scope(null) }, ...plans.map((p) => ({ passPlan: p, ...scope(p.id) }))],
    };
  }

  /** One version in full (to read an older one from the history). */
  async getVersion(tenantId: string, id: string) {
    const v = await this.prisma.db.contractVersion.findFirst({ where: { id, tenantId }, select: VERSION_SELECT });
    if (!v) throw notFound('CONTRACT_NOT_FOUND');
    return { ...this.view(v), passPlanId: v.passPlanId };
  }

  /** Publish new terms for a scope as version + 1. Existing signing records keep pointing at their version. */
  async publish(tenantId: string, staffId: string, input: PublishInput) {
    if (!(await this.canManage(tenantId, staffId))) throw new AppError(403, 'FORBIDDEN', 'contract management permission required');
    const db = this.prisma.db;
    if (input.passPlanId) {
      const plan = await db.passPlan.findFirst({ where: { id: input.passPlanId, tenantId }, select: { id: true } });
      if (!plan) throw notFound('PASS_PLAN_NOT_FOUND');
    }
    const last = await db.contractVersion.findFirst({
      where: { tenantId, passPlanId: input.passPlanId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    try {
      const v = await db.contractVersion.create({
        data: { tenantId, passPlanId: input.passPlanId, version: (last?.version ?? 0) + 1, title: input.title, body: input.body, publishedById: staffId },
        select: VERSION_SELECT,
      });
      return { ...this.view(v), passPlanId: v.passPlanId };
    } catch (e) {
      // someone else published the same scope at the same moment: ask to reload rather than guess
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('CONTRACT_VERSION_CONFLICT', 'A newer version was just published');
      throw e;
    }
  }
}
