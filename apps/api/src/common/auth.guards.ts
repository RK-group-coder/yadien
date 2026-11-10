import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AppError, unauthorized, UUID_RE } from './errors';
import type { TenantRequest } from './request-context';

/**
 * AUTH STUB. Identifies the caller from X-Member-Id / X-Staff-Id headers.
 * Replace with real auth (OTP login → JWT carrying tenant_id + member_id) before production.
 * The important property already holds: the principal must belong to the resolved tenant.
 */
@Injectable()
export class MemberAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<TenantRequest>();
    const id = req.header('x-member-id');
    if (!id || !UUID_RE.test(id) || !req.tenantId) throw unauthorized('MEMBER_AUTH_REQUIRED');
    const m = await this.prisma.db.member.findFirst({ where: { id, tenantId: req.tenantId }, select: { id: true } });
    if (!m) throw unauthorized('MEMBER_AUTH_REQUIRED');
    req.memberId = m.id;
    return true;
  }
}

@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<TenantRequest>();
    const id = req.header('x-staff-id');
    if (!id || !UUID_RE.test(id) || !req.tenantId) throw unauthorized('STAFF_AUTH_REQUIRED');
    const s = await this.prisma.db.staff.findFirst({ where: { id, tenantId: req.tenantId, active: true }, select: { id: true } });
    if (!s) throw unauthorized('STAFF_AUTH_REQUIRED');
    req.staffId = s.id;
    return true;
  }
}

/** A coach-only account must never inherit the legacy admin controller's broad read endpoints. */
@Injectable()
export class AdminWorkspaceGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<TenantRequest>();
    if (!req.tenantId || !req.staffId) throw unauthorized('STAFF_AUTH_REQUIRED');
    const staff = await this.prisma.db.staff.findFirst({
      where: { tenantId: req.tenantId, id: req.staffId, active: true },
      select: { role: { select: { permissions: true } } },
    });
    const permissions = staff?.role.permissions ?? [];
    if (!permissions.some((p) => p !== 'coach.workspace')) throw new AppError(403, 'ADMIN_WORKSPACE_REQUIRED', '此帳號無店內管理權限');
    return true;
  }
}
