import { Prisma } from '@prisma/client';
import { addDays, localDate } from '../common/time';

/** Complete, zero-filled local calendar days, not rolling 24-hour buckets.
 * Sources: visit.entered_at (entry events), sale.created_at / sale.total (POS receipts).
 * Callers must constrain tenant/branch before passing rows. Today's bucket is partial.
 */
export function operatingTrend(now: Date, timezone: string, visits: { enteredAt: Date }[], sales: { createdAt: Date; total: Prisma.Decimal }[]) {
  const through = localDate(now, timezone);
  const first = addDays(new Date(`${through}T00:00:00Z`), -29);
  const days = Array.from({ length: 30 }, (_, i) => ({ date: addDays(first, i).toISOString().slice(0, 10), visits: 0, revenue: new Prisma.Decimal(0) }));
  const byDate = new Map(days.map(day => [day.date, day]));
  for (const visit of visits) {
    if (visit.enteredAt > now) continue;
    const day = byDate.get(localDate(visit.enteredAt, timezone));
    if (day) day.visits++;
  }
  for (const sale of sales) {
    if (sale.createdAt > now) continue;
    const day = byDate.get(localDate(sale.createdAt, timezone));
    if (day) day.revenue = day.revenue.plus(sale.total);
  }
  return { timezone, from: days[0].date, through, days: days.map(day => ({ ...day, revenue: day.revenue.toFixed(2) })) };
}
