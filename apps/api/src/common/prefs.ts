import { badRequest } from './errors';

export type ReceiptMode = 'NONE' | 'RECEIPT_INVOICE' | 'RECEIPT_ONLY';
export type CutoffMode = 'START' | 'END' | 'BEFORE';

/** 系統設定 stored in tenant_settings.prefs (JSON). Every key has a default, so `{}` is a valid value. */
export interface Prefs {
  /** 會員端最晚自行預約時間: until class start, until class end, or N minutes before start */
  bookingCutoff: { mode: CutoffMode; minutes: number };
  /** 重複課程: later weeks follow the booking window relative to their own date, or open together with the first week */
  repeatRule: 'FOLLOW' | 'SAME_AS_FIRST';
  /** 未達最低開課人數自動停課 N hours before start */
  autoCancel: { enabled: boolean; hoursBefore: number };
  /** 課前提醒 */
  reminder: { enabled: boolean; hoursBefore: number };
  /** 系統自動通知 */
  notify: { bookingConfirmed: boolean; bookingCancelled: boolean; sessionCancelled: boolean; substitute: boolean };
  /** 單據與發票 */
  receipts: { sale: ReceiptMode; topup: ReceiptMode; pass: ReceiptMode; checkin: ReceiptMode };
  /** 品牌 App 課程圖片依課程或依老師顯示 */
  courseImage: 'COURSE' | 'COACH';
}

export const DEFAULT_PREFS: Prefs = {
  bookingCutoff: { mode: 'START', minutes: 0 },
  repeatRule: 'FOLLOW',
  autoCancel: { enabled: false, hoursBefore: 3 },
  reminder: { enabled: true, hoursBefore: 2 },
  notify: { bookingConfirmed: true, bookingCancelled: true, sessionCancelled: true, substitute: true },
  receipts: { sale: 'RECEIPT_INVOICE', topup: 'RECEIPT_INVOICE', pass: 'RECEIPT_INVOICE', checkin: 'NONE' },
  courseImage: 'COURSE',
};

const RECEIPT_MODES: ReceiptMode[] = ['NONE', 'RECEIPT_INVOICE', 'RECEIPT_ONLY'];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const pick = <T,>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const intIn = (v: unknown, min: number, max: number, d: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Stored JSON → Prefs with defaults for anything missing or out of range (never throws). */
export function readPrefs(raw: unknown): Prefs {
  const r = obj(raw);
  const c = obj(r.bookingCutoff), a = obj(r.autoCancel), m = obj(r.reminder), n = obj(r.notify), rc = obj(r.receipts);
  const d = DEFAULT_PREFS;
  return {
    bookingCutoff: { mode: pick(c.mode, ['START', 'END', 'BEFORE'] as const, d.bookingCutoff.mode), minutes: intIn(c.minutes, 0, 1440, d.bookingCutoff.minutes) },
    repeatRule: pick(r.repeatRule, ['FOLLOW', 'SAME_AS_FIRST'] as const, d.repeatRule),
    autoCancel: { enabled: bool(a.enabled, d.autoCancel.enabled), hoursBefore: intIn(a.hoursBefore, 1, 72, d.autoCancel.hoursBefore) },
    reminder: { enabled: bool(m.enabled, d.reminder.enabled), hoursBefore: intIn(m.hoursBefore, 1, 48, d.reminder.hoursBefore) },
    notify: {
      bookingConfirmed: bool(n.bookingConfirmed, d.notify.bookingConfirmed),
      bookingCancelled: bool(n.bookingCancelled, d.notify.bookingCancelled),
      sessionCancelled: bool(n.sessionCancelled, d.notify.sessionCancelled),
      substitute: bool(n.substitute, d.notify.substitute),
    },
    receipts: {
      sale: pick(rc.sale, RECEIPT_MODES, d.receipts.sale),
      topup: pick(rc.topup, RECEIPT_MODES, d.receipts.topup),
      pass: pick(rc.pass, RECEIPT_MODES, d.receipts.pass),
      checkin: pick(rc.checkin, RECEIPT_MODES, d.receipts.checkin),
    },
    courseImage: pick(r.courseImage, ['COURSE', 'COACH'] as const, d.courseImage),
  };
}

/** A PATCH body merged onto the current prefs. Unlike readPrefs, invalid values are rejected. */
export function mergePrefs(cur: Prefs, body: unknown): Prefs {
  const b = obj(body);
  const next: Prefs = JSON.parse(JSON.stringify(cur));
  const bad = (k: string) => badRequest('INVALID_INPUT', `invalid ${k}`);
  for (const [k, v] of Object.entries(b)) {
    switch (k) {
      case 'bookingCutoff': {
        const c = obj(v);
        if (c.mode !== undefined) {
          if (c.mode !== 'START' && c.mode !== 'END' && c.mode !== 'BEFORE') throw bad(k);
          next.bookingCutoff.mode = c.mode;
        }
        if (c.minutes !== undefined) { if (!Number.isInteger(c.minutes) || (c.minutes as number) < 0 || (c.minutes as number) > 1440) throw bad(k); next.bookingCutoff.minutes = c.minutes as number; }
        break;
      }
      case 'repeatRule':
        if (v !== 'FOLLOW' && v !== 'SAME_AS_FIRST') throw bad(k);
        next.repeatRule = v;
        break;
      case 'autoCancel':
      case 'reminder': {
        const o = obj(v);
        const max = k === 'autoCancel' ? 72 : 48;
        if (o.enabled !== undefined) { if (typeof o.enabled !== 'boolean') throw bad(k); next[k].enabled = o.enabled; }
        if (o.hoursBefore !== undefined) { if (!Number.isInteger(o.hoursBefore) || (o.hoursBefore as number) < 1 || (o.hoursBefore as number) > max) throw bad(k); next[k].hoursBefore = o.hoursBefore as number; }
        break;
      }
      case 'notify':
        for (const [nk, nv] of Object.entries(obj(v))) {
          if (!(nk in next.notify) || typeof nv !== 'boolean') throw bad(`notify.${nk}`);
          (next.notify as Record<string, boolean>)[nk] = nv;
        }
        break;
      case 'receipts':
        for (const [rk, rv] of Object.entries(obj(v))) {
          if (!(rk in next.receipts) || !RECEIPT_MODES.includes(rv as ReceiptMode)) throw bad(`receipts.${rk}`);
          (next.receipts as Record<string, ReceiptMode>)[rk] = rv as ReceiptMode;
        }
        break;
      case 'courseImage':
        if (v !== 'COURSE' && v !== 'COACH') throw bad(k);
        next.courseImage = v;
        break;
      default:
        throw bad(k);
    }
  }
  return next;
}

/** Last instant a member may book a class themselves under the cutoff rule. */
export function bookingClosesAt(p: Prefs, startAt: Date, minutes: number): Date {
  if (p.bookingCutoff.mode === 'END') return new Date(startAt.getTime() + minutes * 60_000);
  if (p.bookingCutoff.mode === 'BEFORE') return new Date(startAt.getTime() - p.bookingCutoff.minutes * 60_000);
  return startAt;
}
