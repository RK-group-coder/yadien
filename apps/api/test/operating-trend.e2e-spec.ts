import { Prisma } from '@prisma/client';
import { operatingTrend } from '../src/sales/operating-trend';

describe('manager operating trend calendar and totals', () => {
  const now = new Date('2026-10-14T02:00:00Z');
  it('includes exactly 30 local calendar days, preserves zero days and the partial current day', () => {
    const result = operatingTrend(now, 'Asia/Taipei', [], []);
    expect(result.days).toHaveLength(30);
    expect(result.from).toBe('2026-09-15');
    expect(result.through).toBe('2026-10-14');
    expect(result.days.every(day => day.visits === 0 && day.revenue === '0.00')).toBe(true);
  });
  it('uses local midnight and exact decimal receipts; excludes out-of-window/future records', () => {
    const dates = ['2026-09-14T15:59:59Z', '2026-09-14T16:00:00Z', '2026-10-13T15:59:59Z', '2026-10-13T16:00:00Z', '2026-10-14T02:00:01Z'];
    const result = operatingTrend(now, 'Asia/Taipei', dates.map(date => ({ enteredAt: new Date(date) })), [
      { createdAt: new Date('2026-10-13T16:00:00Z'), total: new Prisma.Decimal('0.10') },
      { createdAt: new Date('2026-10-13T17:00:00Z'), total: new Prisma.Decimal('0.20') },
      { createdAt: new Date('2026-10-14T03:00:00Z'), total: new Prisma.Decimal('1000') },
    ]);
    expect(result.days[0].visits).toBe(1);
    expect(result.days[28].visits).toBe(1);
    expect(result.days[29]).toEqual({ date: '2026-10-14', visits: 1, revenue: '0.30' });
    expect(result.days.reduce((sum, day) => sum + day.visits, 0)).toBe(3);
  });
  it('supports branch timezones instead of assuming Taipei', () => {
    const result = operatingTrend(now, 'America/New_York', [{ enteredAt: new Date('2026-10-14T01:00:00Z') }], []);
    expect(result.through).toBe('2026-10-13');
    expect(result.days[29].visits).toBe(1);
  });
});
