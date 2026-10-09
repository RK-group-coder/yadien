import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface TenantRequest extends Request {
  tenantId?: string;
  memberId?: string;
  staffId?: string;
}

/** The tenant resolved by TenantMiddleware for this request. */
export const TenantId = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<TenantRequest>().tenantId!;
});

/** The authenticated member (set by MemberAuthGuard). */
export const MemberId = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<TenantRequest>().memberId!;
});

/** The authenticated staff user (set by StaffAuthGuard). */
export const StaffId = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<TenantRequest>().staffId!;
});
