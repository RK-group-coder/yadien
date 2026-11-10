/** Generate public fixtures from a NEW disposable database, never the working database. */
import 'dotenv/config';
import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

async function main() {
  const original = new URL(process.env.DATABASE_URL!);
  if (!['127.0.0.1', 'localhost'].includes(original.hostname)) throw Error('Local PostgreSQL required');
  const name = `athens_preview_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = new URL(original); adminUrl.pathname = '/postgres';
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  let db: PrismaClient | undefined; let app: any; let created = false;
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`); created = true;
    const target = new URL(original); target.pathname = `/${name}`;
    process.env.DATABASE_URL = target.toString();
    delete process.env.TEST_DATABASE_URL;
    process.env.NODE_ENV = 'development';
    const env = { ...process.env };
    console.log('Created isolated fixture database; working data is not read.');
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { env, stdio: 'pipe' });
    for (const script of ['prisma/seed.ts', 'prisma/seed-sales.ts']) {
      execFileSync(process.execPath, [require.resolve('ts-node/dist/bin.js'), '--transpile-only', script], { env, stdio: 'pipe' });
    }
    db = new PrismaClient();
    const tenant = '11111111-1111-4111-8111-111111111111', branch = '11111111-1111-4111-8111-1111111111b1';
    const member = '11111111-1111-4111-8111-1111111111a1';
    const staff = ['11111111-1111-4111-8111-1111111111c1', '11111111-1111-4111-8111-1111111111c2', '11111111-1111-4111-8111-1111111111c3'];
    const manager = await db.staff.findUniqueOrThrow({ where: { id: staff[2] } });
    await db.role.update({ where: { id: manager.roleId }, data: { permissions: ['*'] } });
    for (let i = 0; i < 12; i++) {
      await db.salesLead.create({ data: { tenantId: tenant, branchId: branch, ownerId: staff[i % 2 ? 2 : 1], name: `體驗名單 ${String(i + 1).padStart(2, '0')}（示範）`, phone: `000000${String(i).padStart(4, '0')}`, email: `lead${i + 1}@example.invalid`, source: ['STORE', 'WI', 'BR', 'OTHER'][i % 4] as any, status: ['UNBOOKED', 'UNVISITED', 'FOLLOWING'][i % 3] as any, intake: i >= 9, note: '虛構展示資料，請勿聯絡。' } });
    }
    // Replace seeded contact details, including any example real-world address.
    const members = await db.member.findMany({ where: { tenantId: tenant } });
    for (const [i, m] of members.entries()) await db.member.update({ where: { id: m.id }, data: { name: `展示會員 ${String(i + 1).padStart(3, '0')}`, phone: `0001${String(i).padStart(6, '0')}`, email: `member${i + 1}@example.invalid` } });
    await db.branch.update({ where: { id: branch }, data: { name: '雅典健身・展示館', address: '虛構展示地址', phone: '0000000000' } });
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('../src/app.module');
    app = await NestFactory.create(AppModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
    const fixtures: Record<string, any> = {};
    const get = async (path: string, key = path.split('?')[0], who = staff[2]) => {
      const r = await fetch(base + path, { headers: { 'X-Tenant-Id': tenant, 'X-Member-Id': member, 'X-Staff-Id': who } });
      if (!r.ok) throw Error(`${path}: ${r.status} ${await r.text()}`);
      const value = await r.json(); fixtures[key] = value; return value;
    };
    for (const path of [
      `/branches/${branch}`, '/course-categories', `/branches/${branch}/coaches`, `/branches/${branch}/sessions`, `/branches/${branch}/menu`,
      `/me/summary?branchId=${branch}`, '/me/bookings', '/me/orders', '/me/profile',
      `/admin/branches/${branch}/sessions`, `/admin/branches/${branch}/orders`, '/admin/contracts',
      `/admin/branches/${branch}/courses`, `/admin/branches/${branch}/schedule?from=${day}&days=30`,
      `/admin/branches/${branch}/rules`, `/admin/branches/${branch}/coaches`,
      `/admin/branches/${branch}/bookings?from=${day}&to=${day}&by=start`, '/admin/member-list',
      '/admin/roles', '/admin/staff', '/admin/pos/catalog', `/admin/branches/${branch}/sales`,
      '/admin/member-fields', '/admin/settings/prefs', `/admin/branches/${branch}/info`,
      '/admin/notifications', '/admin/banners', '/admin/coupons', '/admin/members?q=展示',
      `/admin/branches/${branch}/visits/inside`, `/admin/branches/${branch}/traffic/day`, `/admin/branches/${branch}/traffic/month`,
    ]) await get(path);
    for (const who of staff) {
      await get('/admin/me', `/admin/me:${who}`, who);
      await get(`/sales/branches/${branch}`, `/sales/branches/${branch}:${who}`, who);
    }
    for (const m of members) await get(`/admin/members/${m.id}`);
    for (const scope of fixtures['/admin/contracts'].scopes) for (const version of scope.history) await get(`/admin/contracts/${version.id}`);
    const out = resolve('../web/app/demo/fixtures.json');
    mkdirSync(resolve('../web/app/demo'), { recursive: true });
    writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), fixtureDate: day, fixtures }));
    console.log(`Exported ${Object.keys(fixtures).length} synthetic read-only responses.`);
  } finally {
    if (app) await app.close();
    if (db) await db.$disconnect();
    if (created) { await admin.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`); console.log('Removed disposable fixture database; working database untouched.'); }
    await admin.$disconnect();
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
