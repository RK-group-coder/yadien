import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { badRequest, notFound, UUID_RE } from './errors';
import type { TenantRequest } from './request-context';

/**
 * Resolves the tenant for every request from the X-Tenant-Id header.
 * (Later: derive from sub-domain / custom domain / JWT claim instead.)
 */
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  private readonly known = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  async use(req: TenantRequest, _res: Response, next: NextFunction) {
    try {
      const raw = req.header('x-tenant-id');
      if (!raw || !UUID_RE.test(raw)) throw badRequest('TENANT_REQUIRED', 'X-Tenant-Id header (UUID) is required');
      if (!this.known.has(raw)) {
        const t = await this.prisma.db.tenant.findUnique({ where: { id: raw }, select: { id: true } });
        if (!t) throw notFound('TENANT_NOT_FOUND');
        this.known.add(raw);
      }
      req.tenantId = raw;
      next();
    } catch (e) {
      next(e);
    }
  }
}
