import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { notFound } from '../common/errors';

export interface EffectiveSettings {
  timezone: string;
  bookingOpenDays: number;
  publishDays: number;
  cancelDeadlineHours: number;
}

export const DEFAULT_SETTINGS: EffectiveSettings = {
  timezone: 'Asia/Taipei',
  bookingOpenDays: 7,
  publishDays: 30,
  cancelDeadlineHours: 12,
};

/** Tenant-level settings with per-branch override (NULL in branch_settings = inherit). */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async effective(tenantId: string, branchId: string, tx?: Tx): Promise<EffectiveSettings> {
    const db = tx ?? this.prisma.db;
    const branch = await db.branch.findFirst({ where: { id: branchId, tenantId }, include: { settings: true } });
    if (!branch) throw notFound('BRANCH_NOT_FOUND');
    const t = await db.tenantSettings.findUnique({ where: { tenantId } });
    const b = branch.settings;
    return {
      timezone: branch.timezone ?? t?.timezone ?? DEFAULT_SETTINGS.timezone,
      bookingOpenDays: b?.bookingOpenDays ?? t?.bookingOpenDays ?? DEFAULT_SETTINGS.bookingOpenDays,
      publishDays: b?.publishDays ?? t?.publishDays ?? DEFAULT_SETTINGS.publishDays,
      cancelDeadlineHours: b?.cancelDeadlineHours ?? t?.cancelDeadlineHours ?? DEFAULT_SETTINGS.cancelDeadlineHours,
    };
  }
}
