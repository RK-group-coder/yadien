import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient, Prisma } from '@prisma/client';
import { AppModule } from '../src/app.module';

export const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface TestApp {
  app: INestApplication;
  baseUrl: string;
  close(): Promise<void>;
}

export async function startApp(jsonLimit?: string): Promise<TestApp> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  if (jsonLimit) app.useBodyParser('json', { limit: jsonLimit });
  await app.listen(0, '127.0.0.1');
  const addr = app.getHttpServer().address();
  return {
    app,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => app.close(),
  };
}

export interface Caller {
  tenantId: string;
  memberId?: string;
  staffId?: string;
}

export async function api(
  t: TestApp,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  who: Caller,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; body: any; headers: Headers }> {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-tenant-id': who.tenantId, ...extraHeaders };
  if (who.memberId) headers['x-member-id'] = who.memberId;
  if (who.staffId) headers['x-staff-id'] = who.staffId;
  const res = await fetch(t.baseUrl + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

export function book(t: TestApp, who: Caller, body: Record<string, unknown>, key = randomUUID()) {
  return api(t, 'POST', '/bookings', who, body, { 'idempotency-key': key });
}

/** YYYY-MM-DD in Asia/Taipei. */
export function tpeDate(at: Date): Date {
  const s = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(at);
  return new Date(`${s}T00:00:00Z`);
}

export interface World {
  tenantId: string;
  branchId: string;
  staffId: string;
  categoryId: string;
  otherCategoryId: string;
  courseId: string;
  coachId: string;
  roomId: string;
  ticketTypeId: string;
}

/** A fresh, independent tenant with one branch, staff, coach (on shift), room, course. */
export async function createWorld(name = 'T'): Promise<World> {
  const tenantId = randomUUID();
  const branchId = randomUUID();
  await prisma.tenant.create({ data: { id: tenantId, name: `${name}-${tenantId.slice(0, 6)}`, slug: `t-${tenantId}` } });
  await prisma.tenantSettings.create({ data: { tenantId, bookingOpenDays: 7, publishDays: 30, cancelDeadlineHours: 12 } });
  await prisma.branch.create({ data: { id: branchId, tenantId, name: `${name} branch` } });
  const role = await prisma.role.create({ data: { tenantId, name: 'manager', permissions: ['*'] } });
  const staff = await prisma.staff.create({ data: { tenantId, roleId: role.id, name: 'boss', email: `boss@${tenantId}` } });
  await prisma.staffBranch.create({ data: { tenantId, staffId: staff.id, branchId } });
  const cat = await prisma.courseCategory.create({ data: { tenantId, code: 'DYN', name: '動態團課' } });
  const other = await prisma.courseCategory.create({ data: { tenantId, code: 'HYROX', name: 'HYROX' } });
  const coach = await prisma.coach.create({ data: { tenantId, name: 'Coach', type: 'STAFF' } });
  await prisma.coachBranch.create({ data: { tenantId, coachId: coach.id, branchId } });
  await prisma.coachShift.create({
    data: { tenantId, branchId, coachId: coach.id, startAt: new Date(Date.now() - DAY), endAt: new Date(Date.now() + 30 * DAY) },
  });
  const room = await prisma.room.create({ data: { tenantId, branchId, name: 'Room', tier: 'OPEN', capacity: 40 } });
  const course = await prisma.course.create({ data: { tenantId, categoryId: cat.id, name: 'Burn', type: 'GROUP' } });
  const tt = await prisma.ticketType.create({ data: { tenantId, name: '團課點數', categoryId: null } });
  return {
    tenantId,
    branchId,
    staffId: staff.id,
    categoryId: cat.id,
    otherCategoryId: other.id,
    courseId: course.id,
    coachId: coach.id,
    roomId: room.id,
    ticketTypeId: tt.id,
  };
}

let slot = 0;
/**
 * Insert a session directly. Defaults: starts in 2 days, published, booking open.
 * Each call gets a distinct start minute so sessions never coincide.
 */
export async function createSession(
  w: World,
  o: Partial<{ capacity: number; startInHours: number; bookingOpenAt: Date; publishAt: Date; courseId: string; status: 'NORMAL' | 'CANCELLED' }> = {},
) {
  const startAt = new Date(Date.now() + (o.startInHours ?? 48) * HOUR + slot++ * 60_000);
  return prisma.session.create({
    data: {
      tenantId: w.tenantId,
      branchId: w.branchId,
      courseId: o.courseId ?? w.courseId,
      coachId: w.coachId,
      roomId: w.roomId,
      startAt,
      minutes: 50,
      capacity: o.capacity ?? 20,
      publishAt: o.publishAt ?? new Date(Date.now() - DAY),
      bookingOpenAt: o.bookingOpenAt ?? new Date(Date.now() - HOUR),
      status: o.status ?? 'NORMAL',
    },
  });
}

let phoneSeq = 0;
/** n members, each with one wallet of `balance` credits. */
export async function createMembers(w: World, n: number, balance = 5, opts: { expiresAt?: Date; unitValue?: number } = {}) {
  const members: Prisma.MemberCreateManyInput[] = [];
  const wallets: Prisma.MemberWalletCreateManyInput[] = [];
  for (let i = 0; i < n; i++) {
    const id = randomUUID();
    members.push({ id, tenantId: w.tenantId, phone: `09${String(phoneSeq++).padStart(8, '0')}`, name: `M${i}` });
    wallets.push({
      id: randomUUID(),
      tenantId: w.tenantId,
      memberId: id,
      ticketTypeId: w.ticketTypeId,
      balance,
      unitValue: opts.unitValue ?? null,
      expiresAt: opts.expiresAt ?? new Date(Date.now() + 60 * DAY),
    });
  }
  await prisma.member.createMany({ data: members });
  await prisma.memberWallet.createMany({ data: wallets });
  return members.map((m, i) => ({ memberId: m.id as string, walletId: wallets[i].id as string }));
}

/** A monthly pass plan + an active membership for the member. perMonth null = unlimited. */
export async function createMembership(
  w: World,
  memberId: string,
  o: { perMonth: number | null; paidThrough?: Date | null; status?: 'ACTIVE' | 'PAUSED'; addon?: { perMonth: number | null } },
) {
  const plan = await prisma.passPlan.create({
    data: { tenantId: w.tenantId, code: `P-${randomUUID()}`, name: 'plan', monthlyPrice: 888, contractMonths: 12 },
  });
  await prisma.planEntitlement.create({ data: { tenantId: w.tenantId, passPlanId: plan.id, categoryId: w.categoryId, perMonth: o.perMonth } });
  const m = await prisma.membership.create({
    data: {
      tenantId: w.tenantId,
      memberId,
      passPlanId: plan.id,
      contractStart: tpeDate(new Date(Date.now() - DAY)),
      contractEnd: tpeDate(new Date(Date.now() + 365 * DAY)),
      billingMode: 'MANUAL',
      // default: paid through the far future so month boundaries never flake the test
      paidThrough: o.paidThrough === undefined ? tpeDate(new Date(Date.now() + 90 * DAY)) : o.paidThrough,
      status: o.status ?? 'ACTIVE',
    },
  });
  if (o.addon) {
    const addon = await prisma.planAddon.create({
      data: { tenantId: w.tenantId, passPlanId: plan.id, categoryId: w.categoryId, name: 'addon', perMonth: o.addon.perMonth },
    });
    await prisma.membershipAddon.create({
      data: { tenantId: w.tenantId, membershipId: m.id, planAddonId: addon.id, startDate: tpeDate(new Date(Date.now() - DAY)) },
    });
  }
  return m;
}

export async function walletBalance(walletId: string) {
  return (await prisma.memberWallet.findUniqueOrThrow({ where: { id: walletId } })).balance;
}

export async function bookedCount(sessionId: string) {
  return (await prisma.session.findUniqueOrThrow({ where: { id: sessionId } })).bookedCount;
}
