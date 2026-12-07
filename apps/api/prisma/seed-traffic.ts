/**
 * Demo 入館紀錄 for the 流量統計 page: ~75 days of visits with a realistic daily shape (morning and
 * evening peaks, quieter weekends, slow growth) plus a few members inside right now.
 *
 * Called by seed.ts, and runnable on its own without wiping anything else:
 *   pnpm --filter @athens/api exec ts-node --transpile-only prisma/seed-traffic.ts
 * It replaces only the demo branches' visits and adds demo members (phones 0955xxxxxx) when missing.
 */
import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';

const DAY = 86_400_000;
const TZ_OFFSET_H = 8; // Asia/Taipei, no DST
const MAX_STAY_MS = 4 * 3_600_000; // keep in sync with VisitsService.MAX_STAY_HOURS

/** relative weight of check-ins starting in each local hour */
const HOUR_WEIGHT: Record<number, number> = { 6: 2, 7: 6, 8: 5, 9: 3, 10: 2, 11: 2, 12: 4, 13: 3, 14: 1.5, 15: 1.5, 16: 2, 17: 4, 18: 8, 19: 9, 20: 6, 21: 3 };
const SURNAMES = '陳林黃張李王吳劉蔡楊許鄭謝郭洪曾邱廖賴周徐蘇葉莊呂江何蕭羅高';
const GIVEN = ['怡君', '雅婷', '家豪', '志明', '宜蓁', '冠廷', '佳穎', '柏翰', '詩涵', '承恩', '欣妤', '俊宏', '品妍', '宇軒', '思妤', '建宏', '郁婷', '彥廷', '芷晴', '子豪', '筱涵', '冠宇', '雨萱', '哲瑋'];

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Midnight (Taipei) of the local day `daysAgo` before today. */
function taipeiMidnight(daysAgo: number): number {
  const n = new Date(Date.now() + TZ_OFFSET_H * 3_600_000);
  return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) - TZ_OFFSET_H * 3_600_000 - daysAgo * DAY;
}

export async function seedTraffic(
  prisma: PrismaClient,
  o: { tenantId: string; branchId: string; members: number; perDay: number; phonePrefix: string; seed: number; days?: number },
) {
  const rand = rng(o.seed);
  const days = o.days ?? 75;

  // demo members (kept across runs, matched by phone)
  const existing = await prisma.member.findMany({ where: { tenantId: o.tenantId, phone: { startsWith: o.phonePrefix } }, select: { id: true } });
  const want = o.members - existing.length;
  if (want > 0) {
    const data: Prisma.MemberCreateManyInput[] = [];
    for (let i = existing.length; i < o.members; i++) {
      const name = SURNAMES[Math.floor(rand() * SURNAMES.length)] + GIVEN[Math.floor(rand() * GIVEN.length)];
      data.push({ tenantId: o.tenantId, phone: `${o.phonePrefix}${String(i).padStart(10 - o.phonePrefix.length, '0')}`, name });
    }
    await prisma.member.createMany({ data, skipDuplicates: true });
  }
  const pool = await prisma.member.findMany({ where: { tenantId: o.tenantId, phone: { startsWith: o.phonePrefix } }, select: { id: true }, orderBy: { phone: 'asc' } });
  // a few regulars come far more often than everyone else
  const weights = pool.map((_, i) => (i < pool.length * 0.15 ? 6 : i < pool.length * 0.5 ? 2 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  // the last fifth joined during the period: no visits before their join day (so 新會員 shows up)
  const joinedDaysAgo = pool.map((_, i) => (i >= pool.length * 0.8 ? Math.floor(rand() * 45) : days));
  const pickIdx = () => {
    let r = rand() * total;
    for (let i = 0; i < pool.length; i++) if ((r -= weights[i]) < 0) return i;
    return pool.length - 1;
  };
  const hours = Object.keys(HOUR_WEIGHT).map(Number);
  const hourTotal = hours.reduce((n, h) => n + HOUR_WEIGHT[h], 0);
  const pickHour = () => {
    let r = rand() * hourTotal;
    for (const h of hours) if ((r -= HOUR_WEIGHT[h]) < 0) return h;
    return 19;
  };

  await prisma.visit.deleteMany({ where: { tenantId: o.tenantId, branchId: o.branchId } });
  const now = Date.now();
  const rows: Prisma.VisitCreateManyInput[] = [];
  const busyUntil = new Map<string, number>(); // no overlapping stays for one member
  for (let d = days; d >= 0; d--) {
    const midnight = taipeiMidnight(d);
    const wd = new Date(midnight + TZ_OFFSET_H * 3_600_000).getUTCDay();
    const growth = 1 + (days - d) * 0.004;
    const weekend = wd === 0 || wd === 6 ? 0.65 : wd === 5 ? 0.85 : 1;
    const n = Math.round(o.perDay * growth * weekend * (0.85 + rand() * 0.3));
    const entries: number[] = [];
    for (let i = 0; i < n; i++) entries.push(midnight + pickHour() * 3_600_000 + Math.floor(rand() * 60) * 60_000);
    entries.sort((a, b) => a - b);
    for (const enteredAt of entries) {
      if (enteredAt > now) continue;
      const free = (i: number) => joinedDaysAgo[i] >= d && (busyUntil.get(pool[i].id) ?? 0) <= enteredAt;
      let idx = pickIdx();
      for (let tries = 0; !free(idx) && tries < 8; tries++) idx = pickIdx();
      if (!free(idx)) continue;
      const memberId = pool[idx].id;
      const stay = (45 + Math.floor(rand() * 75)) * 60_000;
      const forgot = rand() < 0.04; // forgot to check out: closed at the max stay
      const leave = enteredAt + (forgot ? MAX_STAY_MS : stay);
      busyUntil.set(memberId, leave + 3_600_000);
      rows.push({
        tenantId: o.tenantId,
        branchId: o.branchId,
        memberId,
        source: rand() < 0.35 ? 'CLASS' : 'COUNTER',
        enteredAt: new Date(enteredAt),
        // still inside (or never checked out today) stays open; past forgotten ones are closed at the max stay, as the app does
        exitedAt: leave > now ? null : new Date(leave),
      });
    }
  }
  for (let i = 0; i < rows.length; i += 2000) await prisma.visit.createMany({ data: rows.slice(i, i + 2000) });
  return { members: pool.length, visits: rows.length, insideNow: rows.filter((r) => r.exitedAt === null).length };
}

/**
 * Gives demo members (phone prefix) what real members have, for the 會員清單: about 60% on a monthly plan
 * (a few behind on payment), about 35% holding credits, one suspended. Only members without a plan / wallet
 * are touched, so it can run again.
 */
export async function seedDemoPlans(prisma: PrismaClient, o: { tenantId: string; phonePrefix: string; seed: number }) {
  const rand = rng(o.seed);
  const [plans, ticketTypes, members] = await Promise.all([
    prisma.passPlan.findMany({ where: { tenantId: o.tenantId, active: true }, orderBy: { code: 'asc' } }),
    prisma.ticketType.findMany({ where: { tenantId: o.tenantId } }),
    prisma.member.findMany({
      where: { tenantId: o.tenantId, phone: { startsWith: o.phonePrefix } },
      orderBy: { phone: 'asc' },
      select: { id: true, _count: { select: { memberships: true, wallets: true } } },
    }),
  ]);
  if (!plans.length) return;
  const n = new Date(Date.now() + TZ_OFFSET_H * 3_600_000);
  const today = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
  const endOfMonth = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0));
  const endOfLastMonth = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 0));
  const memberships: Prisma.MembershipCreateManyInput[] = [];
  const wallets: Prisma.MemberWalletCreateManyInput[] = [];
  members.forEach((m, i) => {
    if (!m._count.memberships && rand() < 0.6) {
      const plan = plans[Math.floor(rand() * plans.length)];
      const start = new Date(today.getTime() - Math.floor(30 + rand() * 300) * DAY);
      const unpaid = plan.billingMode === 'MANUAL' && rand() < 0.3;
      memberships.push({
        tenantId: o.tenantId, memberId: m.id, passPlanId: plan.id, billingMode: plan.billingMode, status: 'ACTIVE',
        contractStart: start,
        contractEnd: plan.contractMonths ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + plan.contractMonths, start.getUTCDate() - 1)) : null,
        paidThrough: unpaid ? endOfLastMonth : endOfMonth,
      });
    }
    if (!m._count.wallets && ticketTypes.length && rand() < 0.35) {
      const tt = ticketTypes[Math.floor(rand() * ticketTypes.length)];
      wallets.push({ tenantId: o.tenantId, memberId: m.id, ticketTypeId: tt.id, balance: 1 + Math.floor(rand() * 9), expiresAt: new Date(Date.now() + (10 + Math.floor(rand() * 120)) * DAY) });
    }
  });
  if (memberships.length) await prisma.membership.createMany({ data: memberships });
  if (wallets.length) await prisma.memberWallet.createMany({ data: wallets });
  const last = members[members.length - 3];
  if (last) await prisma.member.updateMany({ where: { tenantId: o.tenantId, id: last.id }, data: { status: 'SUSPENDED' } });
}

/** Counter goods for the POS demo and a front-desk account. Idempotent: matched by name / email. */
export async function seedPosDemo(prisma: PrismaClient, o: { tenantId: string; branchId: string; deskEmail: string }) {
  const goods: [category: string, name: string, price: number][] = [
    ['費用', '入會費', 1000],
    ['費用', '轉讓手續費', 1500],
    ['飲品', '乳清蛋白飲', 120],
    ['飲品', '運動飲料', 40],
    ['用品', '毛巾租借', 30],
    ['用品', '置物櫃月租', 300],
  ];
  for (const [cat, name, price] of goods) {
    const c = await prisma.productCategory.upsert({ where: { tenantId_name: { tenantId: o.tenantId, name: cat } }, create: { tenantId: o.tenantId, name: cat }, update: {} });
    if (!(await prisma.product.findFirst({ where: { tenantId: o.tenantId, name } }))) await prisma.product.create({ data: { tenantId: o.tenantId, categoryId: c.id, name, price } });
  }
  const deskPerms = ['booking:redeem', 'session:read', 'visits.manage', 'booking.proxy', 'pos.sell', 'members.manage'];
  let desk = await prisma.role.findFirst({ where: { tenantId: o.tenantId, name: '櫃台' } });
  desk = desk
    ? await prisma.role.update({ where: { id: desk.id }, data: { permissions: deskPerms } })
    : await prisma.role.create({ data: { tenantId: o.tenantId, name: '櫃台', permissions: deskPerms } });
  if (!(await prisma.role.findFirst({ where: { tenantId: o.tenantId, name: '教練' } }))) {
    await prisma.role.create({ data: { tenantId: o.tenantId, name: '教練', permissions: ['booking:redeem', 'session:read'] } });
  }
  if (!(await prisma.staff.findFirst({ where: { tenantId: o.tenantId, email: o.deskEmail } }))) {
    const s = await prisma.staff.create({ data: { tenantId: o.tenantId, roleId: desk.id, name: '櫃台小雅', email: o.deskEmail } });
    await prisma.staffBranch.create({ data: { tenantId: o.tenantId, staffId: s.id, branchId: o.branchId } });
  }
}

/** 系統設定 / 行銷 demo: 會館資料, member fields, banners, coupons (with a few redeemed sales), notifications. Idempotent per section. */
export async function seedMarketingDemo(prisma: PrismaClient, o: { tenantId: string; branchId: string; address: string; phone: string }) {
  const t = o.tenantId;
  const now = Date.now();
  const DAY = 86_400_000;
  const branch = await prisma.branch.findFirst({ where: { id: o.branchId, tenantId: t }, select: { address: true } });
  if (branch && !branch.address) {
    await prisma.branch.update({
      where: { id: o.branchId },
      data: { address: o.address, phone: o.phone, openHours: '週一至週五 06:30–23:00；週末 08:00–20:00', intro: '小班制團課與一對一私人教練，課前 10 分鐘開放報到。' },
    });
  }
  if (!(await prisma.memberFieldDef.count({ where: { tenantId: t } }))) {
    await prisma.memberFieldDef.createMany({
      data: [
        { tenantId: t, key: 'f_emerg', label: '緊急聯絡人', type: 'TEXT', options: [], sortOrder: 0 },
        { tenantId: t, key: 'f_goal', label: '運動目標', type: 'SELECT', options: ['減脂', '增肌', '體態雕塑', '舒壓放鬆'], sortOrder: 1 },
        { tenantId: t, key: 'f_birth', label: '生日', type: 'DATE', options: [], sortOrder: 2 },
        { tenantId: t, key: 'f_source', label: '得知管道', type: 'SELECT', options: ['朋友介紹', 'Instagram', 'Google 搜尋', '路過'], sortOrder: 3 },
      ],
    });
    const members = await prisma.member.findMany({ where: { tenantId: t }, select: { id: true }, take: 60, orderBy: { createdAt: 'asc' } });
    const goals = ['減脂', '增肌', '體態雕塑', '舒壓放鬆'];
    const src = ['朋友介紹', 'Instagram', 'Google 搜尋', '路過'];
    for (const [i, m] of members.entries()) {
      await prisma.member.update({ where: { id: m.id }, data: { customFields: { f_goal: goals[i % 4], f_source: src[(i * 3) % 4] } } });
    }
  }
  if (!(await prisma.banner.count({ where: { tenantId: t } }))) {
    await prisma.banner.createMany({
      data: [
        { tenantId: t, title: '秋季新課上線', subtitle: '核心燃脂 HIIT・每週二四晚間', imageUrl: '/coaches/mia-photo.jpg', sortOrder: 0 },
        { tenantId: t, title: '帶朋友來體驗', subtitle: '雙人同行首堂免費', imageUrl: '/coaches/ajie-photo.jpg', sortOrder: 1 },
        { tenantId: t, title: '週年慶預告', subtitle: '11/1 起點數方案 85 折', imageUrl: '/coaches/anna-photo.jpg', startsAt: new Date(now + 14 * DAY), sortOrder: 2 },
      ],
    });
  }
  if (!(await prisma.coupon.count({ where: { tenantId: t } }))) {
    const vip = await prisma.coupon.create({ data: { tenantId: t, code: 'WELCOME200', name: '新會員折 200', kind: 'AMOUNT', value: 200, minSpend: 1000, usageLimit: 100 } });
    await prisma.coupon.create({ data: { tenantId: t, code: 'AUTUMN15', name: '秋季 85 折', kind: 'PERCENT', value: 15, endsAt: new Date(now + 30 * DAY) } });
    await prisma.coupon.create({ data: { tenantId: t, code: 'SUMMER10', name: '夏日 9 折', kind: 'PERCENT', value: 10, endsAt: new Date(now - 10 * DAY), active: false } });
    // a few redeemed sales so 成效 has numbers
    const product = await prisma.product.findFirst({ where: { tenantId: t, active: true, price: { gte: 1000 } }, orderBy: { price: 'asc' } })
      ?? await prisma.product.findFirst({ where: { tenantId: t, active: true }, orderBy: { price: 'desc' } });
    const staff = await prisma.staff.findFirst({ where: { tenantId: t }, select: { id: true } });
    if (product && staff) {
      const qty = Math.max(1, Math.ceil(1000 / Number(product.price)));
      for (let i = 0; i < 7; i++) {
        const subtotal = new Prisma.Decimal(product.price).mul(qty);
        await prisma.sale.create({
          data: {
            tenantId: t, branchId: o.branchId, staffId: staff.id, paymentMethod: i % 2 ? 'CARD' : 'CASH', idempotencyKey: `demo-coupon-${t}-${i}`,
            subtotal, discount: 200, couponDiscount: 200, couponId: vip.id, total: subtotal.sub(200), createdAt: new Date(now - (i * 3 + 1) * DAY),
            items: { create: [{ tenantId: t, kind: 'PRODUCT', refId: product.id, name: product.name, unitPrice: product.price, qty }] },
          },
        });
      }
      await prisma.coupon.update({ where: { id: vip.id }, data: { usedCount: 7 } });
    }
  }
  if (!(await prisma.notification.count({ where: { tenantId: t, staffId: { not: null } } }))) {
    const staff = await prisma.staff.findFirst({ where: { tenantId: t }, select: { id: true } });
    const members = await prisma.member.findMany({ where: { tenantId: t, status: 'ACTIVE' }, select: { id: true } });
    const sent = [
      { title: '國慶連假營業時間', body: '10/10 當天 09:00–18:00 營業，團課照常，私人課請與教練確認。', days: 3, read: 0.62 },
      { title: '新教練加入：Mia', body: 'Mia 教練專長核心與體態雕塑，本週起每週二四晚間開課，歡迎預約體驗。', days: 8, read: 0.48 },
    ];
    for (const n of sent) {
      const at = new Date(now - n.days * DAY);
      const row = await prisma.notification.create({
        data: { tenantId: t, title: n.title, body: n.body, channels: ['APP'], audience: { type: 'ALL' }, sendAt: at, sentAt: at, status: 'SENT', recipientCount: members.length, staffId: staff?.id ?? null },
      });
      await prisma.memberNotification.createMany({
        data: members.map((m, i) => ({ tenantId: t, notificationId: row.id, memberId: m.id, readAt: i / members.length < n.read ? new Date(at.getTime() + (i % 40) * 3_600_000) : null })),
        skipDuplicates: true,
      });
    }
    await prisma.notification.create({
      data: { tenantId: t, title: '週年慶開跑', body: '11/1–11/7 點數方案全面 85 折，現場購買再送毛巾一條！', channels: ['APP', 'EMAIL'], audience: { type: 'ALL' }, sendAt: new Date(now + 5 * DAY), staffId: staff?.id ?? null },
    });
  }
}

async function main() {
  const { IDS } = await import('./seed-ids');
  const prisma = new PrismaClient();
  try {
    const body = await seedTraffic(prisma, { tenantId: IDS.bodyTenant, branchId: IDS.bodyBranch, members: 160, perDay: 95, phonePrefix: '0955', seed: 11 });
    const yoga = await seedTraffic(prisma, { tenantId: IDS.yogaTenant, branchId: IDS.yogaBranch, members: 90, perDay: 42, phonePrefix: '0955', seed: 22 });
    await seedPosDemo(prisma, { tenantId: IDS.bodyTenant, branchId: IDS.bodyBranch, deskEmail: 'desk@body.example' });
    await seedPosDemo(prisma, { tenantId: IDS.yogaTenant, branchId: IDS.yogaBranch, deskEmail: 'desk@yoga.example' });
    await seedDemoPlans(prisma, { tenantId: IDS.bodyTenant, phonePrefix: '0955', seed: 33 });
    await seedDemoPlans(prisma, { tenantId: IDS.yogaTenant, phonePrefix: '0955', seed: 44 });
    await seedMarketingDemo(prisma, { tenantId: IDS.bodyTenant, branchId: IDS.bodyBranch, address: '台北市信義區松仁路 58 號 3F', phone: '02-2720-1688' });
    await seedMarketingDemo(prisma, { tenantId: IDS.yogaTenant, branchId: IDS.yogaBranch, address: '台北市大安區敦化南路一段 233 巷 12 號', phone: '02-2771-5520' });
    console.log(`體態美學所：${body.members} 位示範會員、${body.visits} 筆入館紀錄、目前館內 ${body.insideNow} 人`);
    console.log(`瑜伽館：${yoga.members} 位示範會員、${yoga.visits} 筆入館紀錄、目前館內 ${yoga.insideNow} 人`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
