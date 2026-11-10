import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppError, badRequest, conflict, notFound, UUID_RE } from '../common/errors';
import { PERMISSION_KEYS, PERMISSIONS, requirePermission, staffCan } from '../common/permissions';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 權限管理: roles (a name + permission keys) and staff accounts (name, email, role, branches, active).
 * A role holding `*` is the owner role: its permissions can't be edited here, so nobody locks the brand out.
 */
@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async roles(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [roles, canEdit] = await Promise.all([
      db.role.findMany({ where: { tenantId }, orderBy: { name: 'asc' }, select: { id: true, name: true, permissions: true, _count: { select: { staff: true } } } }),
      staffCan(db, tenantId, staffId, 'accounts.manage'),
    ]);
    return {
      canEdit,
      permissions: PERMISSIONS,
      roles: roles
        .map(({ _count, ...r }) => ({ ...r, owner: r.permissions.includes('*'), staffCount: _count.staff }))
        .sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name, 'zh-Hant')),
    };
  }

  static parseRole(body: any, partial = false): { name?: string; permissions?: string[] } {
    const b = body ?? {};
    const out: { name?: string; permissions?: string[] } = {};
    if (!partial || b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 20) throw badRequest('INVALID_INPUT', 'name must be 1..20 characters');
      out.name = b.name.trim();
    }
    if (!partial || b.permissions !== undefined) {
      const p = b.permissions ?? [];
      if (!Array.isArray(p) || !p.every((x: unknown) => typeof x === 'string' && PERMISSION_KEYS.has(x))) throw badRequest('INVALID_INPUT', 'unknown permission');
      out.permissions = [...new Set(p as string[])];
    }
    return out;
  }

  async createRole(tenantId: string, staffId: string, input: { name?: string; permissions?: string[] }) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'accounts.manage');
    try {
      return await db.role.create({ data: { tenantId, name: input.name!, permissions: input.permissions ?? [] } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('ROLE_NAME_TAKEN');
      throw e;
    }
  }

  async updateRole(tenantId: string, staffId: string, roleId: string, input: { name?: string; permissions?: string[] }) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'accounts.manage');
    const r = await db.role.findFirst({ where: { id: roleId, tenantId } });
    if (!r) throw notFound('ROLE_NOT_FOUND');
    if (r.permissions.includes('*') && input.permissions) throw new AppError(403, 'OWNER_ROLE_LOCKED', 'the owner role always has every permission');
    try {
      return await db.role.update({ where: { id: r.id, tenantId }, data: input });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('ROLE_NAME_TAKEN');
      throw e;
    }
  }

  async staffList(tenantId: string, staffId: string) {
    const db = this.prisma.db;
    const [staff, branches, roles, canEdit] = await Promise.all([
      db.staff.findMany({
        where: { tenantId },
        orderBy: [{ active: 'desc' }, { name: 'asc' }],
        select: {
          id: true, name: true, email: true, active: true,
          role: { select: { id: true, name: true, permissions: true } },
          branches: { where: { tenantId }, select: { branch: { select: { id: true, name: true } } } },
          coach: { select: { id: true, name: true, type: true } },
        },
      }),
      db.branch.findMany({ where: { tenantId }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } }),
      db.role.findMany({ where: { tenantId }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      staffCan(db, tenantId, staffId, 'accounts.manage'),
    ]);
    return {
      canEdit,
      me: staffId,
      branches,
      roles,
      staff: staff.map(({ branches: bs, role: { permissions, ...role }, ...s }) => ({ ...s, role: { ...role, owner: permissions.includes('*') }, branches: bs.map((b) => b.branch) })),
    };
  }

  static parseStaff(body: any, partial = false): { name?: string; email?: string; roleId?: string; branchIds?: string[]; active?: boolean } {
    const b = body ?? {};
    const out: { name?: string; email?: string; roleId?: string; branchIds?: string[]; active?: boolean } = {};
    if (!partial || b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 30) throw badRequest('INVALID_INPUT', 'name must be 1..30 characters');
      out.name = b.name.trim();
    }
    if (!partial || b.email !== undefined) {
      if (typeof b.email !== 'string' || !EMAIL_RE.test(b.email.trim()) || b.email.length > 120) throw badRequest('INVALID_EMAIL', 'email is not valid');
      out.email = b.email.trim().toLowerCase();
    }
    if (!partial || b.roleId !== undefined) {
      if (typeof b.roleId !== 'string' || !UUID_RE.test(b.roleId)) throw badRequest('INVALID_INPUT', 'roleId must be a UUID');
      out.roleId = b.roleId;
    }
    if (!partial || b.branchIds !== undefined) {
      const ids = b.branchIds ?? [];
      if (!Array.isArray(ids) || !ids.length || !ids.every((x: unknown) => typeof x === 'string' && UUID_RE.test(x))) throw badRequest('INVALID_INPUT', 'pick at least one branch');
      out.branchIds = [...new Set(ids as string[])];
    }
    if (b.active !== undefined) {
      if (typeof b.active !== 'boolean') throw badRequest('INVALID_INPUT', 'active must be boolean');
      out.active = b.active;
    }
    return out;
  }

  private async check(tenantId: string, roleId?: string, branchIds?: string[]) {
    const db = this.prisma.db;
    if (roleId && !(await db.role.findFirst({ where: { id: roleId, tenantId }, select: { id: true } }))) throw notFound('ROLE_NOT_FOUND');
    if (branchIds && (await db.branch.count({ where: { tenantId, id: { in: branchIds } } })) !== branchIds.length) throw notFound('BRANCH_NOT_FOUND');
  }

  async createStaff(tenantId: string, staffId: string, input: ReturnType<typeof AccountsService.parseStaff>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'accounts.manage');
    await this.check(tenantId, input.roleId, input.branchIds);
    try {
      return await db.$transaction(async (tx) => {
        const s = await tx.staff.create({ data: { tenantId, name: input.name!, email: input.email!, roleId: input.roleId!, active: input.active ?? true } });
        await tx.staffBranch.createMany({ data: input.branchIds!.map((branchId) => ({ tenantId, staffId: s.id, branchId })) });
        return s;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('STAFF_EMAIL_TAKEN');
      throw e;
    }
  }

  async updateStaff(tenantId: string, staffId: string, targetId: string, input: ReturnType<typeof AccountsService.parseStaff>) {
    const db = this.prisma.db;
    await requirePermission(db, tenantId, staffId, 'accounts.manage');
    const t = await db.staff.findFirst({ where: { id: targetId, tenantId }, select: { id: true } });
    if (!t) throw notFound('STAFF_NOT_FOUND');
    if (targetId === staffId && (input.active === false || input.roleId)) throw conflict('CANNOT_CHANGE_SELF', 'you cannot deactivate yourself or change your own role');
    await this.check(tenantId, input.roleId, input.branchIds);
    const { branchIds, ...fields } = input;
    try {
      return await db.$transaction(async (tx) => {
        const s = await tx.staff.update({ where: { id: targetId, tenantId }, data: fields });
        if (branchIds) {
          await tx.staffBranch.deleteMany({ where: { tenantId, staffId: targetId } });
          await tx.staffBranch.createMany({ data: branchIds.map((branchId) => ({ tenantId, staffId: targetId, branchId })) });
        }
        return s;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('STAFF_EMAIL_TAKEN');
      throw e;
    }
  }
}
