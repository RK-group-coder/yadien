/**
 * Demo seed: two tenants (brands) that share nothing.
 *   1. 體態美學所 — dynamic group classes (動態團課) + HYROX
 *   2. 瑜伽館     — mat yoga, reformer group, 1-on-1 Pilates (open vs VIP room pricing)
 *
 * DEV ONLY: wipes every table first. Fixed UUIDs for tenants/branches/demo members so the
 * README and the web skeleton can reference them.
 *
 * Prices the business has not decided yet are provisional placeholders: the display name carries
 * "（暫定）" and the line has a `// 暫定` comment. The UI shows the marker wherever such a price appears.
 */
import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';
import { seedContracts, type PlanForContract } from './contract-templates';
import { IDS } from './seed-ids';
import { seedDemoPlans, seedMarketingDemo, seedPosDemo, seedTraffic } from './seed-traffic';

const prisma = new PrismaClient();

export { IDS };

const TZ_OFFSET_H = 8; // Asia/Taipei, no DST
const DAY = 86_400_000;

/** Instant for local Taipei date (days from today) at hh:mm. */
function taipei(daysFromToday: number, hh: number, mm = 0): Date {
  const nowTpe = new Date(Date.now() + TZ_OFFSET_H * 3_600_000);
  const base = Date.UTC(nowTpe.getUTCFullYear(), nowTpe.getUTCMonth(), nowTpe.getUTCDate());
  return new Date(base + daysFromToday * DAY + (hh - TZ_OFFSET_H) * 3_600_000 + mm * 60_000);
}

/** Last day of the current Taipei month, as a DATE (UTC midnight). */
function endOfThisMonth(): Date {
  const n = new Date(Date.now() + TZ_OFFSET_H * 3_600_000);
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0));
}
function todayDate(): Date {
  const n = new Date(Date.now() + TZ_OFFSET_H * 3_600_000);
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
}
function plusMonths(d: Date, m: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, d.getUTCDate() - 1));
}

/** The demo plans as contract inputs (prices as plain numbers). */
function asContractPlans(...plans: { id: string; name: string; monthlyPrice: Prisma.Decimal | null; contractMonths: number | null; billingMode: 'RECURRING' | 'MANUAL' }[]): PlanForContract[] {
  return plans.map((p) => ({ ...p, monthlyPrice: p.monthlyPrice == null ? null : Number(p.monthlyPrice) }));
}

/** Demo coach photos, served by the web app from apps/web/public/coaches. */
function photos(slug: string) {
  return { avatarUrl: `/coaches/${slug}-avatar.jpg`, photoUrl: `/coaches/${slug}-photo.jpg` };
}

async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
  }
}

async function shifts(tenantId: string, branchId: string, coachIds: string[], days = 30) {
  const data: Prisma.CoachShiftCreateManyInput[] = [];
  for (let d = 0; d < days; d++) {
    for (const coachId of coachIds) data.push({ tenantId, branchId, coachId, startAt: taipei(d, 7), endAt: taipei(d, 22) });
  }
  await prisma.coachShift.createMany({ data });
}

async function sessions(
  tenantId: string,
  branchId: string,
  items: { courseId: string; coachId: string; roomId: string; hh: number; capacity: number; minSize: number; minutes: number }[],
  s: { publishDays: number; bookingOpenDays: number } = { publishDays: 30, bookingOpenDays: 7 },
  days = 14,
) {
  const data: Prisma.SessionCreateManyInput[] = [];
  for (let d = 1; d <= days; d++) {
    for (const it of items) {
      const startAt = taipei(d, it.hh);
      data.push({
        tenantId,
        branchId,
        courseId: it.courseId,
        coachId: it.coachId,
        roomId: it.roomId,
        startAt,
        minutes: it.minutes,
        capacity: it.capacity,
        minSize: it.minSize,
        publishAt: new Date(startAt.getTime() - s.publishDays * DAY),
        bookingOpenAt: new Date(startAt.getTime() - s.bookingOpenDays * DAY),
      });
    }
  }
  await prisma.session.createMany({ data });
}

/** 館內點餐 demo menu. Every price is 暫定 (placeholder) until the café sets its prices. */
async function menu(tenantId: string, branchId: string) {
  const items: [section: string, name: string, description: string, price: number][] = [
    ['蛋白飲', '木瓜蛋白飲', '新鮮木瓜、鮮奶、乳清蛋白，蛋白質約 25g', 150], // 暫定
    ['蛋白飲', '香蕉可可蛋白飲', '香蕉、無糖可可、乳清蛋白', 140], // 暫定
    ['蛋白飲', '莓果優格蛋白飲', '綜合莓果、希臘優格、乳清蛋白', 150], // 暫定
    ['咖啡茶飲', '美式咖啡', '單品豆，冰 / 熱', 70], // 暫定
    ['咖啡茶飲', '燕麥拿鐵', '燕麥奶，冰 / 熱', 110], // 暫定
    ['咖啡茶飲', '無糖綠茶', '冷泡', 50], // 暫定
    ['輕食', '舒肥雞胸藜麥沙拉', '舒肥雞胸、藜麥、時蔬', 180], // 暫定
    ['輕食', '地瓜水煮蛋餐盒', '烤地瓜、水煮蛋兩顆', 120], // 暫定
  ];
  await prisma.menuItem.createMany({
    data: items.map(([section, name, description, price], i) => ({ tenantId, branchId, section, name, description, price, sortOrder: i })),
  });
}

async function seedBodyAesthetics() {
  const tenantId = IDS.bodyTenant;
  const branchId = IDS.bodyBranch;
  await prisma.tenant.create({ data: { id: tenantId, name: '體態美學所', slug: 'body-aesthetics' } });
  await prisma.tenantSettings.create({ data: { tenantId } }); // defaults: open 7d, publish 30d, cancel 12h
  await prisma.branch.create({ data: { id: branchId, tenantId, name: '體態美學所' } });

  const manager = await prisma.role.create({ data: { tenantId, name: '店長', permissions: ['*'] } });
  await prisma.role.create({ data: { tenantId, name: '櫃台', permissions: ['booking:redeem', 'session:read', 'visits.manage'] } });
  await prisma.staff.create({ data: { id: IDS.bodyStaff, tenantId, roleId: manager.id, name: '王店長', email: 'manager@body.example' } });
  await prisma.staffBranch.create({ data: { tenantId, staffId: IDS.bodyStaff, branchId } });

  const dyn = await prisma.courseCategory.create({ data: { tenantId, code: 'DYNAMIC', name: '動態團課' } });
  const hyrox = await prisma.courseCategory.create({ data: { tenantId, code: 'HYROX', name: 'HYROX' } });

  const c1 = await prisma.coach.create({ data: { tenantId, name: '阿傑教練', type: 'STAFF', ...photos('ajie') } });
  const c2 = await prisma.coach.create({ data: { tenantId, name: 'Mia 教練', type: 'FREELANCE', ...photos('mia') } });
  for (const c of [c1, c2]) {
    await prisma.coachBranch.create({ data: { tenantId, coachId: c.id, branchId } });
    for (const cat of [dyn, hyrox]) await prisma.coachCourseCategory.create({ data: { tenantId, coachId: c.id, categoryId: cat.id } });
  }
  await shifts(tenantId, branchId, [c1.id, c2.id]);
  await menu(tenantId, branchId);

  const room = await prisma.room.create({ data: { tenantId, branchId, name: '團課教室', tier: 'OPEN', capacity: 20 } });
  const burn = await prisma.course.create({
    data: { tenantId, categoryId: dyn.id, name: '燃脂循環', type: 'GROUP', defaultMinutes: 50, defaultCapacity: 20, defaultMinSize: 3, description: '高強度間歇循環，全身燃脂' },
  });
  const hyroxCourse = await prisma.course.create({
    data: { tenantId, categoryId: hyrox.id, name: 'HYROX 模擬訓練', type: 'GROUP', defaultMinutes: 60, defaultCapacity: 16, defaultMinSize: 3, description: '8 站功能訓練＋跑步，比賽節奏模擬' },
  });
  await sessions(tenantId, branchId, [
    { courseId: burn.id, coachId: c1.id, roomId: room.id, hh: 7, capacity: 20, minSize: 3, minutes: 50 },
    { courseId: hyroxCourse.id, coachId: c2.id, roomId: room.id, hh: 12, capacity: 16, minSize: 3, minutes: 60 },
    { courseId: burn.id, coachId: c2.id, roomId: room.id, hh: 19, capacity: 20, minSize: 3, minutes: 50 },
  ]);

  // Monthly plans
  const p888 = await prisma.passPlan.create({
    data: { tenantId, code: 'P888_1Y', name: '888 一年約', monthlyPrice: 888, contractMonths: 12, billingMode: 'RECURRING' },
  });
  await prisma.planEntitlement.createMany({
    data: [
      { tenantId, passPlanId: p888.id, categoryId: dyn.id, perMonth: 6 },
      { tenantId, passPlanId: p888.id, categoryId: hyrox.id, perMonth: null }, // HYROX 無限
    ],
  });
  const p1088 = await prisma.passPlan.create({
    data: { tenantId, code: 'P1088_NC', name: '1088 無綁約', monthlyPrice: 1088, contractMonths: null, billingMode: 'MANUAL' },
  });
  await prisma.planEntitlement.create({ data: { tenantId, passPlanId: p1088.id, categoryId: dyn.id, perMonth: 4 } });
  const free = await prisma.passPlan.create({
    data: { tenantId, code: 'FREE_COMBO', name: '自由配（暫定）', monthlyPrice: 1288, contractMonths: null }, // 暫定
  });
  await prisma.planEntitlement.create({ data: { tenantId, passPlanId: free.id, categoryId: dyn.id, perMonth: null } }); // base: 動態團課無限
  await prisma.planAddon.create({
    data: { tenantId, passPlanId: free.id, categoryId: hyrox.id, name: '加購 HYROX（暫定）', monthlyPrice: 300, perMonth: 4 }, // 暫定：價格與堂數
  });
  // Contract terms v1 (範本) for the general rules and each plan
  const contracts = await seedContracts(prisma, tenantId, IDS.bodyStaff, '體態美學所', asContractPlans(p888, p1088, free));

  // Point tickets
  const tt = await prisma.ticketType.create({ data: { tenantId, name: '團課點數', categoryId: null } });
  const tp = await prisma.ticketPlan.create({
    data: { tenantId, ticketTypeId: tt.id, name: '團課 10 堂（暫定）', credits: 10, price: 3000, validDays: 90 }, // 暫定
  });

  // Demo member: 888 membership paid through this month + a 10-credit wallet.
  await prisma.member.create({ data: { id: IDS.bodyMember, tenantId, phone: '0912000001', name: '陳小美' } });
  const start = todayDate();
  await prisma.membership.create({
    data: {
      tenantId,
      memberId: IDS.bodyMember,
      passPlanId: p888.id,
      contractStart: start,
      contractEnd: plusMonths(start, 12),
      billingMode: 'RECURRING',
      paidThrough: endOfThisMonth(),
      contractVersionId: contracts.get(p888.id),
      contractSignedAt: new Date(),
    },
  });
  await prisma.memberWallet.create({
    data: { tenantId, memberId: IDS.bodyMember, ticketTypeId: tt.id, ticketPlanId: tp.id, balance: 10, expiresAt: new Date(Date.now() + 90 * DAY) },
  });
}

async function seedYoga() {
  const tenantId = IDS.yogaTenant;
  const branchId = IDS.yogaBranch;
  await prisma.tenant.create({ data: { id: tenantId, name: '瑜伽館', slug: 'yoga-house' } });
  await prisma.tenantSettings.create({ data: { tenantId, cancelDeadlineHours: 24 } });
  await prisma.branch.create({ data: { id: branchId, tenantId, name: '瑜伽館 大安館' } });
  // Example of a branch override: this branch opens booking 3 days before instead of 7.
  await prisma.branchSettings.create({ data: { tenantId, branchId, bookingOpenDays: 3 } });

  const manager = await prisma.role.create({ data: { tenantId, name: '館長', permissions: ['*'] } });
  await prisma.staff.create({ data: { id: IDS.yogaStaff, tenantId, roleId: manager.id, name: '林館長', email: 'manager@yoga.example' } });
  await prisma.staffBranch.create({ data: { tenantId, staffId: IDS.yogaStaff, branchId } });

  const mat = await prisma.courseCategory.create({ data: { tenantId, code: 'MAT', name: '墊上瑜伽' } });
  const ref = await prisma.courseCategory.create({ data: { tenantId, code: 'REFORMER', name: '器械團課' } });
  const pil = await prisma.courseCategory.create({ data: { tenantId, code: 'PILATES_1ON1', name: '1對1 皮拉提斯' } });

  const y1 = await prisma.coach.create({ data: { tenantId, name: 'Yuki 老師', type: 'STAFF' } });
  const y2 = await prisma.coach.create({ data: { tenantId, name: '安娜老師', type: 'FREELANCE', ...photos('anna') } });
  const y3 = await prisma.coach.create({ data: { tenantId, name: '小林老師', type: 'FREELANCE', ...photos('lin') } });
  const quals: [typeof y1, (typeof mat)[]][] = [
    [y1, [mat, ref]],
    [y2, [ref, pil]],
    [y3, [mat, pil]],
  ];
  for (const [c, cats] of quals) {
    await prisma.coachBranch.create({ data: { tenantId, coachId: c.id, branchId } });
    for (const cat of cats) await prisma.coachCourseCategory.create({ data: { tenantId, coachId: c.id, categoryId: cat.id } });
  }
  await shifts(tenantId, branchId, [y1.id, y2.id, y3.id]);
  await menu(tenantId, branchId);

  const matRoom = await prisma.room.create({ data: { tenantId, branchId, name: '墊上教室', tier: 'OPEN', capacity: 10 } });
  const refRoom = await prisma.room.create({ data: { tenantId, branchId, name: '器械教室', tier: 'OPEN', capacity: 6 } });
  await prisma.room.create({ data: { tenantId, branchId, name: '私教室 A', tier: 'OPEN', capacity: 2 } });
  await prisma.room.create({ data: { tenantId, branchId, name: 'VIP 私教室', tier: 'VIP', capacity: 2 } });

  const matCourse = await prisma.course.create({
    data: { tenantId, categoryId: mat.id, name: '墊上瑜伽', type: 'GROUP', defaultMinutes: 60, defaultCapacity: 10, defaultMinSize: 3 },
  });
  const refCourse = await prisma.course.create({
    data: { tenantId, categoryId: ref.id, name: '器械皮拉提斯團課', type: 'GROUP', defaultMinutes: 55, defaultCapacity: 6, defaultMinSize: 2 },
  });
  const pilCourse = await prisma.course.create({
    data: { tenantId, categoryId: pil.id, name: '1對1 皮拉提斯', type: 'PRIVATE', defaultMinutes: 60, defaultCapacity: 1 },
  });
  // course × room tier pricing — provisional amounts, final prices not decided yet
  await prisma.coursePrice.createMany({
    data: [
      { tenantId, courseId: pilCourse.id, roomTier: 'OPEN', price: 1800 }, // 暫定
      { tenantId, courseId: pilCourse.id, roomTier: 'VIP', price: 2200 }, // 暫定
    ],
  });

  // Mat yoga capacity varies 7–10 per session.
  await sessions(tenantId, branchId, [
    { courseId: matCourse.id, coachId: y1.id, roomId: matRoom.id, hh: 9, capacity: 10, minSize: 3, minutes: 60 },
    { courseId: matCourse.id, coachId: y3.id, roomId: matRoom.id, hh: 18, capacity: 7, minSize: 3, minutes: 60 },
    { courseId: refCourse.id, coachId: y2.id, roomId: refRoom.id, hh: 19, capacity: 6, minSize: 2, minutes: 55 },
  ], { publishDays: 30, bookingOpenDays: 3 }); // branch override

  const p888 = await prisma.passPlan.create({
    data: { tenantId, code: 'P888_1Y', name: '888 一年約', monthlyPrice: 888, contractMonths: 12, billingMode: 'RECURRING' },
  });
  await prisma.planEntitlement.createMany({
    data: [
      { tenantId, passPlanId: p888.id, categoryId: mat.id, perMonth: 6 },
      { tenantId, passPlanId: p888.id, categoryId: ref.id, perMonth: 1 },
    ],
  });
  const p1088 = await prisma.passPlan.create({
    data: { tenantId, code: 'P1088_NC', name: '1088 無綁約', monthlyPrice: 1088, contractMonths: null, billingMode: 'MANUAL' },
  });
  await prisma.planEntitlement.create({ data: { tenantId, passPlanId: p1088.id, categoryId: mat.id, perMonth: 4 } });
  const free = await prisma.passPlan.create({
    data: { tenantId, code: 'FREE_COMBO', name: '自由配（暫定）', monthlyPrice: 1288, contractMonths: null }, // 暫定
  });
  // ASSUMPTION: base unlimited category for the yoga studio is 墊上瑜伽.
  await prisma.planEntitlement.create({ data: { tenantId, passPlanId: free.id, categoryId: mat.id, perMonth: null } });
  await prisma.planAddon.create({
    data: { tenantId, passPlanId: free.id, categoryId: ref.id, name: '加購器械團課（暫定）', monthlyPrice: 400, perMonth: 4 }, // 暫定：價格與堂數
  });
  const contracts = await seedContracts(prisma, tenantId, IDS.yogaStaff, '瑜伽館', asContractPlans(p888, p1088, free));

  const privTicket = await prisma.ticketType.create({ data: { tenantId, name: '1對1 皮拉提斯堂數', categoryId: pil.id } });
  await prisma.ticketPlan.create({
    data: { tenantId, ticketTypeId: privTicket.id, name: '1對1 皮拉提斯 10 堂（暫定）', credits: 10, price: 16000, validDays: 180 }, // 暫定
  });
  const groupTicket = await prisma.ticketType.create({ data: { tenantId, name: '團課堂數', categoryId: null } });

  await prisma.member.create({ data: { id: IDS.yogaMember, tenantId, phone: '0912000001', name: '林小雅' } }); // same phone as other brand: OK, unique per tenant
  const start = todayDate();
  await prisma.membership.create({
    data: {
      tenantId,
      memberId: IDS.yogaMember,
      passPlanId: p1088.id,
      contractStart: start,
      contractEnd: null,
      billingMode: 'MANUAL',
      paidThrough: endOfThisMonth(),
      contractVersionId: contracts.get(p1088.id),
      contractSignedAt: new Date(),
    },
  });
  await prisma.memberWallet.create({
    data: { tenantId, memberId: IDS.yogaMember, ticketTypeId: groupTicket.id, balance: 5, expiresAt: new Date(Date.now() + 60 * DAY) },
  });
}

async function main() {
  if (process.env.NODE_ENV === 'production' || /prod/i.test(process.env.DATABASE_URL ?? '')) {
    throw new Error('Refusing to run the demo seed (it truncates all tables) against a production database');
  }
  await wipe();
  await seedBodyAesthetics();
  await seedYoga();
  await seedTraffic(prisma, { tenantId: IDS.bodyTenant, branchId: IDS.bodyBranch, members: 160, perDay: 95, phonePrefix: '0955', seed: 11 });
  await seedTraffic(prisma, { tenantId: IDS.yogaTenant, branchId: IDS.yogaBranch, members: 90, perDay: 42, phonePrefix: '0955', seed: 22 });
  await seedPosDemo(prisma, { tenantId: IDS.bodyTenant, branchId: IDS.bodyBranch, deskEmail: 'desk@body.example' });
  await seedPosDemo(prisma, { tenantId: IDS.yogaTenant, branchId: IDS.yogaBranch, deskEmail: 'desk@yoga.example' });
  await seedDemoPlans(prisma, { tenantId: IDS.bodyTenant, phonePrefix: '0955', seed: 33 });
  await seedDemoPlans(prisma, { tenantId: IDS.yogaTenant, phonePrefix: '0955', seed: 44 });
  await seedMarketingDemo(prisma, { tenantId: IDS.bodyTenant, branchId: IDS.bodyBranch, address: '台北市信義區松仁路 58 號 3F', phone: '02-2720-1688' });
  await seedMarketingDemo(prisma, { tenantId: IDS.yogaTenant, branchId: IDS.yogaBranch, address: '台北市大安區敦化南路一段 233 巷 12 號', phone: '02-2771-5520' });
  const n = await prisma.session.count();
  console.log(`Seeded 2 tenants, ${n} sessions, ${await prisma.visit.count()} visits.`);
  console.log(`體態美學所 tenant=${IDS.bodyTenant} branch=${IDS.bodyBranch} member=${IDS.bodyMember} staff=${IDS.bodyStaff}`);
  console.log(`瑜伽館     tenant=${IDS.yogaTenant} branch=${IDS.yogaBranch} member=${IDS.yogaMember} staff=${IDS.yogaStaff}`);
  console.log(`Web: http://localhost:3000/?tenant=${IDS.bodyTenant}&branch=${IDS.bodyBranch}&member=${IDS.bodyMember}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
