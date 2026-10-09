import type { PaymentChoice, SessionRow, Summary } from './api';
import { lastDayOfMonth, localDateOf, localTimeOf, slotPeriod } from './format';

export interface Slot {
  time: string;
  sessions: SessionRow[];
  full: boolean;
  notOpen: boolean;
  booked: boolean;
  seatsLeft: number;
}

/** Group a day's sessions by local start time (HH:mm), then into 早上 / 中午 / 晚上. */
export function groupSlots(sessions: SessionRow[], tz: string, bookedSessionIds: Set<string>) {
  const byTime = new Map<string, SessionRow[]>();
  for (const s of sessions) {
    const t = localTimeOf(s.startAt, tz);
    byTime.set(t, [...(byTime.get(t) ?? []), s]);
  }
  const slots: Slot[] = [...byTime.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([time, list]) => {
      const bookable = list.filter((s) => s.bookingOpen && s.seatsLeft > 0 && !bookedSessionIds.has(s.id));
      return {
        time,
        sessions: list,
        full: list.every((s) => s.seatsLeft <= 0),
        notOpen: list.every((s) => !s.bookingOpen),
        booked: list.some((s) => bookedSessionIds.has(s.id)) && bookable.length === 0,
        seatsLeft: bookable.reduce((n, s) => n + s.seatsLeft, 0),
      };
    });
  const groups: { label: string; slots: Slot[] }[] = [];
  for (const label of ['早上', '中午', '晚上'] as const) {
    const g = slots.filter((s) => slotPeriod(s.time) === label);
    if (g.length) groups.push({ label, slots: g });
  }
  return groups;
}

export const sessionDisabled = (s: SessionRow, booked: Set<string>) => !s.bookingOpen || s.seatsLeft <= 0 || booked.has(s.id);

export interface PaymentPlan {
  pay: PaymentChoice | null;
  /** What will be charged, e.g. "888 一年約 · 動態團課本月剩 5 堂" */
  label: string;
  /** Why booking is not possible, when pay is null. */
  reason?: string;
}

/**
 * Pick how a session will be paid, mirroring the server rules so the member sees it up front:
 * a paid, in-contract membership with quota left for the category first, then a wallet valid
 * for the category. The server re-checks everything inside the booking transaction.
 */
export function choosePayment(session: SessionRow, summary: Summary | null, tz: string): PaymentPlan {
  if (!summary) return { pay: null, label: '讀取中…', reason: '讀取會員資料中' };
  const day = localDateOf(session.startAt, tz);
  const samePeriod = day.slice(0, 7) === summary.period;
  let reason = '你的方案不包含這類課程，也沒有可用的點數';
  for (const m of summary.memberships) {
    const inContract = m.contractStart <= day && (!m.contractEnd || m.contractEnd >= day);
    const paid = !!m.paidThrough && m.paidThrough >= day;
    for (const q of m.quotas.filter((x) => x.categoryId === session.categoryId)) {
      const remaining = q.perMonth === null ? null : samePeriod ? q.remaining ?? 0 : q.perMonth;
      if (!inContract) { reason = '上課日不在方案合約期間內'; continue; }
      if (!paid) { reason = '該月方案尚未繳費'; continue; }
      if (remaining !== null && remaining <= 0) { reason = `本月${q.category.name}堂數已用完`; continue; }
      const left = remaining === null ? '不限堂數' : `${samePeriod ? '本月' : `${Number(day.slice(5, 7))} 月`}剩 ${remaining} 堂`;
      return { pay: { paymentSource: 'MEMBERSHIP', membershipId: m.id }, label: `${m.planName} · ${q.category.name}${left}` };
    }
  }
  const startMs = new Date(session.startAt).getTime();
  const w = summary.wallets.find(
    (x) => x.balance > 0 && (x.categoryId === null || x.categoryId === session.categoryId) && new Date(x.expiresAt).getTime() >= startMs,
  );
  if (w) return { pay: { paymentSource: 'WALLET', walletId: w.id }, label: `${w.name} · 剩 ${w.balance} 點，扣 1 點` };
  return { pay: null, label: reason, reason };
}

/** "本月已繳費" / "已繳至 11/30" / "本月待繳費" */
export function paidBadge(paidThrough: string | null, today: string): string {
  if (!paidThrough || paidThrough < today) return '本月待繳費';
  if (paidThrough >= lastDayOfMonth(today)) return '本月已繳費';
  return `已繳至 ${Number(paidThrough.slice(5, 7))}/${Number(paidThrough.slice(8, 10))}`;
}

export function uuid(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
