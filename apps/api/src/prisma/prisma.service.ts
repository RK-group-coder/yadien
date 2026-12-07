import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { tenantGuardExtension } from './tenant-guard.extension';

function createClient(url?: string) {
  const base = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
  return { base, db: base.$extends(tenantGuardExtension) };
}

export type Db = ReturnType<typeof createClient>['db'];
/** Transaction client of the tenant-guarded client. */
export type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

/** Generous waits: during a booking rush many transactions queue on one session row. */
export const TX_OPTIONS = { maxWait: 30_000, timeout: 30_000 } as const;

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly base: PrismaClient;
  /** Tenant-guarded client. Use this everywhere. */
  readonly db: Db;

  constructor() {
    const c = createClient(process.env.DATABASE_URL);
    this.base = c.base;
    this.db = c.db;
  }

  async onModuleInit() {
    await this.base.$connect();
  }

  async onModuleDestroy() {
    await this.base.$disconnect();
  }
}
