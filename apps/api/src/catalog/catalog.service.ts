import { Injectable } from '@nestjs/common';
import { normalizeBranchName } from '../common/branch';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { notFound } from '../common/errors';

/** Read-only lookups the member app needs to render (branch header, category tabs). */
@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Course categories of the tenant (used for the category tabs). */
  categories(tenantId: string) {
    return this.prisma.db.courseCategory.findMany({
      where: { tenantId },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
  }

  /** Branch name, brand name and the effective booking rules (window, cancel deadline, timezone). */
  async branch(tenantId: string, branchId: string) {
    const b = await this.prisma.db.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { id: true, name: true, tenant: { select: { name: true } } },
    });
    if (!b) throw notFound('BRANCH_NOT_FOUND');
    const s = await this.settings.effective(tenantId, branchId);
    return {
      id: b.id,
      name: normalizeBranchName(b.name, b.tenant.name),
      tenantName: b.tenant.name,
      timezone: s.timezone,
      bookingOpenDays: s.bookingOpenDays,
      cancelDeadlineHours: s.cancelDeadlineHours,
    };
  }
}
