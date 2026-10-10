import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { notFound } from '../common/errors';
import { addMinutes } from '../common/time';

@Injectable()
export class CoachesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Coaches a member may pick for [startAt, startAt+minutes) at a branch:
   *   - assigned to the branch and active,
   *   - have a coach_shift at that branch fully covering the slot (on duty),
   *   - have no NORMAL session overlapping the slot (at any branch of the tenant),
   *   - optionally qualified for the course category.
   */
  async available(tenantId: string, branchId: string, startAt: Date, minutes: number, categoryId?: string) {
    const branch = await this.prisma.db.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true } });
    if (!branch) throw notFound('BRANCH_NOT_FOUND');
    const endAt = addMinutes(startAt, minutes);
    return this.prisma.db.$queryRaw<{ id: string; name: string; type: string }[]>`
      SELECT c.id, c.name, c.type::text AS type
      FROM coach c
      JOIN coach_branch cb ON cb.coach_id = c.id AND cb.branch_id = ${branchId}::uuid AND cb.tenant_id = c.tenant_id
      WHERE c.tenant_id = ${tenantId}::uuid AND c.active
        AND EXISTS (
          SELECT 1 FROM coach_shift sh
          WHERE sh.tenant_id = c.tenant_id AND sh.coach_id = c.id AND sh.branch_id = ${branchId}::uuid
            AND sh.start_at <= ${startAt} AND sh.end_at >= ${endAt})
        AND NOT EXISTS (
          SELECT 1 FROM "session" s
          WHERE s.tenant_id = c.tenant_id AND s.coach_id = c.id AND s.status = 'NORMAL'
            AND s.start_at < ${endAt} AND s.start_at + make_interval(mins => s.minutes) > ${startAt})
        AND (${categoryId ?? null}::uuid IS NULL OR EXISTS (
          SELECT 1 FROM coach_course_category q
          WHERE q.tenant_id = c.tenant_id AND q.coach_id = c.id AND q.course_category_id = ${categoryId ?? null}::uuid))
      ORDER BY c.name`;
  }

  /** All active coaches assigned to a branch, with the categories each may teach (optionally filtered). */
  async listAtBranch(tenantId: string, branchId: string, categoryId?: string) {
    const branch = await this.prisma.db.branch.findFirst({ where: { id: branchId, tenantId }, select: { id: true } });
    if (!branch) throw notFound('BRANCH_NOT_FOUND');
    const rows = await this.prisma.db.coach.findMany({
      where: {
        tenantId,
        active: true,
        branches: { some: { branchId, tenantId } },
        ...(categoryId ? { categories: { some: { categoryId, tenantId } } } : {}),
      },
      select: { id: true, name: true, type: true, avatarUrl: true, photoUrl: true, categories: { where: { tenantId }, select: { categoryId: true } } },
      orderBy: { name: 'asc' },
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      avatarUrl: c.avatarUrl,
      photoUrl: c.photoUrl,
      categoryIds: c.categories.map((x) => x.categoryId),
    }));
  }
}
