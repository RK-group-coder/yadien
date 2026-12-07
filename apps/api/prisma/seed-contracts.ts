/**
 * DEV ONLY, non-destructive: give an already-seeded database the demo contract terms (v1) without wiping it.
 * For each tenant that has no contract versions yet: publish the general rules + one contract per pass plan
 * (as the tenant's first full-permission staff member), and record existing memberships as signed to v1.
 *   pnpm --filter api exec ts-node --transpile-only prisma/seed-contracts.ts
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { seedContracts } from './contract-templates';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production' || /prod/i.test(process.env.DATABASE_URL ?? '')) {
    throw new Error('Refusing to add demo contracts to a production database');
  }
  for (const t of await prisma.tenant.findMany({ select: { id: true, name: true } })) {
    const tenantId = t.id;
    if (await prisma.contractVersion.count({ where: { tenantId } })) {
      console.log(`${t.name}: already has contracts, skipped`);
      continue;
    }
    const staff = await prisma.staff.findFirst({ where: { tenantId, active: true, role: { permissions: { has: '*' } } }, select: { id: true } });
    if (!staff) {
      console.log(`${t.name}: no manager to publish as, skipped`);
      continue;
    }
    const plans = await prisma.passPlan.findMany({ where: { tenantId }, select: { id: true, name: true, monthlyPrice: true, contractMonths: true, billingMode: true } });
    const ids = await seedContracts(prisma, tenantId, staff.id, t.name, plans.map((p) => ({ ...p, monthlyPrice: p.monthlyPrice == null ? null : Number(p.monthlyPrice) })));
    let linked = 0;
    for (const [passPlanId, contractVersionId] of ids) {
      const r = await prisma.membership.updateMany({
        where: { tenantId, passPlanId, contractVersionId: null },
        data: { contractVersionId, contractSignedAt: new Date() },
      });
      linked += r.count;
    }
    console.log(`${t.name}: published ${ids.size + 1} contracts, ${linked} memberships signed to v1`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
