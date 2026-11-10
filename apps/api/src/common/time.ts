/** Calendar date (YYYY-MM-DD) of an instant in a given IANA timezone. */
export function localDate(at: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Quota period (YYYY-MM) of an instant in a timezone. Quota resets on the 1st, no carry-over. */
export function quotaPeriod(at: Date, timeZone: string): string {
  return localDate(at, timeZone).slice(0, 7);
}

/** A Prisma @db.Date value (UTC midnight) as YYYY-MM-DD. */
export function dateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
export const addHours = (d: Date, h: number) => new Date(d.getTime() + h * 3_600_000);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** UTC offset (minutes) of a timezone at an instant, e.g. +480 for Asia/Taipei. */
function offsetMinutes(at: Date, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at).map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** Instant of a local wall-clock time ('YYYY-MM-DD' + 'HH:mm') in a timezone. */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const naive = new Date(`${date}T${time}:00Z`);
  return addMinutes(naive, -offsetMinutes(naive, timeZone));
}

/** A real calendar date 'YYYY-MM-DD' (rejects 2026-02-31, which Date.parse would roll over). */
export function isYmd(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
}
