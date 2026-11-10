/** Additive LOCAL demo-account binding. Never clears data or creates earnings/attendance. */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { IDS } from './seed-ids';

const db = new PrismaClient();
const coachStaffId = '11111111-1111-4111-8111-1111111111c4';
const coachEmail = 'coach-demo@athens.local';

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('This additive demo setup only runs against a local development database.');
  await db.$transaction(async (tx) => {
    const tenantId = IDS.bodyTenant;
    const branchId = IDS.bodyBranch;
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId, slug: 'body-aesthetics' } });
    const branch = await tx.branch.findFirst({ where: { tenantId, id: branchId } });
    if (!tenant || !branch) throw new Error('Expected synthetic body-aesthetics tenant/branch not found; no changes made.');
    const coaches = await tx.coach.findMany({ where: { tenantId, name: '阿傑教練', type: 'STAFF', active: true, branches: { some: { tenantId, branchId } } } });
    if (coaches.length !== 1) throw new Error('Expected exactly one original synthetic staff coach; refusing an ambiguous binding.');
    const coach = coaches[0];
    if (coach.staffId && coach.staffId !== coachStaffId) throw new Error('The synthetic coach already has another account; refusing to overwrite it.');
    const existing = await tx.staff.findFirst({ where: { OR: [{ id: coachStaffId }, { tenantId, email: coachEmail }] }, include: { role: true } });
    if (existing && (existing.id !== coachStaffId || existing.tenantId !== tenantId || existing.email !== coachEmail || existing.role.name !== '教練（示範）' || existing.role.permissions.some((p) => p !== 'coach.workspace'))) throw new Error('Demo account collision; no existing identity or permissions will be overwritten.');
    const existingRole = await tx.role.findUnique({ where: { tenantId_name: { tenantId, name: '教練（示範）' } } });
    if (existingRole && existingRole.permissions.some((p) => p !== 'coach.workspace')) throw new Error('Demo role has unexpected privileges; refusing to reuse it.');
    const role = await tx.role.upsert({ where: { tenantId_name: { tenantId, name: '教練（示範）' } }, create: { tenantId, name: '教練（示範）', permissions: ['coach.workspace'] }, update: { permissions: ['coach.workspace'] } });
    const staff = existing ?? await tx.staff.create({ data: { id: coachStaffId, tenantId, roleId: role.id, name: '教練（示範）', email: coachEmail } });
    if (!staff.active) throw new Error('The demo coach account was deactivated; refusing to reactivate it.');
    await tx.staffBranch.upsert({ where: { staffId_branchId: { staffId: coachStaffId, branchId } }, create: { tenantId, staffId: coachStaffId, branchId }, update: {} });
    if (!coach.staffId) await tx.coach.update({ where: { id: coach.id, tenantId }, data: { staffId: coachStaffId } });

    // Existing synthetic manager receives only the new payroll capability, preserving all others.
    const manager = await tx.staff.findFirst({ where: { tenantId, id: '11111111-1111-4111-8111-1111111111c3', email: 'sales-manager-demo@athens.local', active: true }, include: { role: true } });
    if (manager && manager.role.name === '銷售主管' && !manager.role.permissions.includes('coach-payroll.manage') && !manager.role.permissions.includes('*')) {
      await tx.role.update({ where: { tenantId, id: manager.roleId }, data: { permissions: [...manager.role.permissions, 'coach-payroll.manage'] } });
    }
  });
  console.log(`Coach workspace ready: http://localhost:5008/coach?staff=${coachStaffId}`);
  console.log('Compensation remains unconfigured. No pay rates, attendance or settlements were fabricated.');
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
