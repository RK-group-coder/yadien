import { Prisma } from '@prisma/client';

/**
 * Defence-in-depth for tenant isolation.
 *
 * Every model except TenantGroup/Tenant is tenant-scoped. This extension refuses
 * to run a query on a tenant-scoped model unless the `where` (reads/updates/deletes)
 * or `data` (creates) names a concrete tenantId. A forgotten filter therefore fails
 * loudly in tests instead of silently leaking another tenant's rows.
 *
 * Raw SQL ($queryRaw / $executeRaw) is not covered: raw statements in this codebase
 * always include `tenant_id = $tenantId` explicitly and are reviewed as such.
 */
const UNSCOPED_MODELS = new Set(['TenantGroup', 'Tenant']);

const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);
const CREATE_OPS = new Set(['create', 'createMany', 'createManyAndReturn']);

export class TenantScopeViolation extends Error {}

function hasTenant(obj: unknown): boolean {
  return (
    !!obj &&
    typeof obj === 'object' &&
    typeof (obj as Record<string, unknown>).tenantId === 'string'
  );
}

export const tenantGuardExtension = Prisma.defineExtension({
  name: 'tenant-guard',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!UNSCOPED_MODELS.has(model)) {
          const a = (args ?? {}) as Record<string, any>;
          if (WHERE_OPS.has(operation) && !hasTenant(a.where)) {
            throw new TenantScopeViolation(`${model}.${operation} without where.tenantId`);
          }
          if (CREATE_OPS.has(operation)) {
            const rows = Array.isArray(a.data) ? a.data : [a.data];
            if (!rows.every(hasTenant)) {
              throw new TenantScopeViolation(`${model}.${operation} without data.tenantId`);
            }
          }
        }
        return query(args);
      },
    },
  },
});
