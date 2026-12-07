import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { BookingService } from '../booking/booking.service';
import { MarketingService } from '../marketing/marketing.service';
import { addHours } from '../common/time';

const EVERY_MS = 60_000;

/**
 * 自動化: runs every minute (off in tests; AUTOMATION_DISABLED=1 turns it off) and on demand from the
 * staff page. Per brand, following 系統設定:
 *   1. 自動停課 — classes starting within N hours still under their minimum size are cancelled and refunded
 *   2. 課前提醒 — one App notification per class to its booked members, N hours before
 *   3. 排程通知 — scheduled notifications whose time has come are delivered
 * Every step is idempotent, so overlapping runs or a manual run right after a timed one are harmless.
 */
@Injectable()
export class AutomationService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Automation');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly bookings: BookingService,
    private readonly marketing: MarketingService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.AUTOMATION_DISABLED === '1') return;
    this.timer = setInterval(() => void this.runAll(), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runAll() {
    if (this.running) return;
    this.running = true;
    try {
      const tenants = await this.prisma.db.tenant.findMany({ select: { id: true } });
      for (const t of tenants) await this.runTenant(t.id).catch((e) => this.log.error(`tenant ${t.id}: ${e}`));
    } finally {
      this.running = false;
    }
  }

  async runTenant(tenantId: string) {
    const db = this.prisma.db;
    const prefs = await this.settings.prefs(tenantId);
    const now = new Date();
    const result = { autoCancelled: 0, reminders: 0, delivered: 0 };

    if (prefs.autoCancel.enabled) {
      const due = await db.$queryRaw<{ id: string; name: string; start_at: Date }[]>`
        SELECT s.id, c.name, s.start_at FROM "session" s JOIN course c ON c.id = s.course_id
        WHERE s.tenant_id = ${tenantId}::uuid AND s.status = 'NORMAL'
          AND s.start_at > ${now} AND s.start_at <= ${addHours(now, prefs.autoCancel.hoursBefore)}
          AND s.booked_count < s.min_size`;
      for (const s of due) {
        // capture who was booked before the cancel empties the roster
        const booked = await db.booking.findMany({ where: { tenantId, sessionId: s.id, status: 'BOOKED' }, select: { memberId: true } });
        try {
          await this.bookings.cancelSession(tenantId, s.id, 'AUTO_MIN_SIZE');
        } catch {
          continue; // cancelled meanwhile
        }
        result.autoCancelled++;
        if (prefs.notify.sessionCancelled && booked.length) {
          await this.marketing.systemNotify(tenantId, `停課通知：${s.name}`, '這堂課未達最低開課人數，已自動停課，點數／堂數已退回帳戶。', { type: 'MEMBERS', ids: booked.map((b) => b.memberId) });
        }
      }
    }

    if (prefs.reminder.enabled) {
      const soon = await db.session.findMany({
        where: { tenantId, status: 'NORMAL', startAt: { gt: now, lte: addHours(now, prefs.reminder.hoursBefore) }, bookedCount: { gt: 0 } },
        select: { id: true, startAt: true, branchId: true, course: { select: { name: true } }, room: { select: { name: true } } },
      });
      for (const s of soon) {
        const sent = await db.notification.findFirst({ where: { tenantId, audience: { path: ['reminderFor'], equals: s.id } }, select: { id: true } });
        if (sent) continue;
        const tz = (await this.settings.effective(tenantId, s.branchId)).timezone;
        const when = new Intl.DateTimeFormat('zh-TW', { timeZone: tz, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(s.startAt);
        const n = await db.notification.create({
          data: {
            tenantId, title: `課前提醒：${s.course.name}`, body: `${when} 在${s.room.name}上課，記得提早到場報到。`,
            channels: ['APP'], audience: { type: 'SESSION', ids: [s.id], reminderFor: s.id }, sendAt: now, staffId: null,
          },
        });
        await this.marketing.deliver(tenantId, n.id);
        result.reminders++;
      }
    }

    const scheduled = await db.notification.findMany({ where: { tenantId, status: 'SCHEDULED', sendAt: { lte: now } }, select: { id: true } });
    for (const n of scheduled) {
      await this.marketing.deliver(tenantId, n.id);
      result.delivered++;
    }
    return result;
  }
}
