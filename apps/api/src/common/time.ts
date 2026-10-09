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
