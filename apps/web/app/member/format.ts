/** Date helpers. Calendar dates are 'YYYY-MM-DD' strings in the branch timezone. */

const WEEK = '日一二三四五六';

export function localDateOf(at: Date | string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

export function localTimeOf(at: Date | string, tz: string): string {
  const s = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(at));
  return s.replace(/^24:/, '00:');
}

const parse = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function addDaysTo(date: string, n: number): string {
  return iso(new Date(parse(date).getTime() + n * 86_400_000));
}
export const weekdayOf = (date: string) => parse(date).getUTCDay();
export const weekdayLabel = (date: string) => '週' + WEEK[weekdayOf(date)];
export const monthOf = (date: string) => Number(date.slice(5, 7));
export const dayOf = (date: string) => Number(date.slice(8, 10));

/** "10 月 12 日 · 週一" */
export function fmtDate(date: string): string {
  return `${monthOf(date)} 月 ${dayOf(date)} 日 · ${weekdayLabel(date)}`;
}
/** "2026/10/12" */
export const fmtYmd = (date: string) => date.slice(0, 10).replaceAll('-', '/');

/** 0912***001 */
export function maskPhone(p: string) {
  return p.length >= 7 ? `${p.slice(0, 4)}***${p.slice(-3)}` : p;
}

/** "10/12" */
export const fmtShort = (date: string) => `${monthOf(date)}/${dayOf(date)}`;

/** First day of the month containing `date`, shifted by `offset` months. */
export function monthStart(date: string, offset = 0): string {
  const d = parse(date);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)));
}
export function daysInMonth(first: string): number {
  const d = parse(first);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}
export function lastDayOfMonth(date: string): string {
  const first = monthStart(date);
  return first.slice(0, 8) + String(daysInMonth(first)).padStart(2, '0');
}

export function slotPeriod(time: string): '早上' | '中午' | '晚上' {
  const h = Number(time.slice(0, 2));
  if (h < 11) return '早上';
  if (h < 17) return '中午';
  return '晚上';
}

export function money(amount: string | number | null): string | null {
  if (amount === null || amount === undefined) return null;
  return 'NT$ ' + Number(amount).toLocaleString('zh-TW', { maximumFractionDigits: 0 });
}

/** Provisional (not yet decided) prices are marked "（暫定）" in their display name. */
export const isProvisional = (name: string) => name.includes('暫定');

export function priceLabel(amount: string | number | null, name: string, suffix = ''): string | null {
  const m = money(amount);
  if (!m) return null;
  return `${m}${suffix}${isProvisional(name) ? '（暫定價）' : ''}`;
}

/** 教練身份別：館內常駐（場館聘任）／自由教練（外部合作） */
export const coachTypeLabel = (t: 'STAFF' | 'FREELANCE') => (t === 'STAFF' ? '館內常駐' : '自由教練');
