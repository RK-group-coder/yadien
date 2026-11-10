import { isPendingIntake, type Lead } from './types';

export type ContactDateFilter = 'ALL' | 'TODAY' | '7' | '21';
export type ContactStatusFilter = 'ALL' | 'UNBOOKED' | 'FOLLOWING';
export const contactDateLabels: Record<ContactDateFilter, string> = {
  ALL: '全部日期', TODAY: '今天未聯繫', '7': '7 天未聯繫', '21': '21 天未聯繫',
};
type ContactLead = Pick<Lead, 'status' | 'intake' | 'contactedAt' | 'contacts'>;

export function lastContactAt(lead: Pick<Lead, 'contactedAt' | 'contacts'>): string | null {
  const times = [lead.contactedAt, ...(lead.contacts ?? []).map(c => c.contactedAt)]
    .filter((at): at is string => !!at && Number.isFinite(Date.parse(at)));
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}
const taipeiDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
export function calendarDay(at: string | number) {
  const parts = taipeiDate.formatToParts(new Date(at));
  const part = (type: string) => Number(parts.find(p => p.type === type)!.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / 86400000;
}
export function matchesContactFilters(lead: ContactLead, date: ContactDateFilter, status: ContactStatusFilter, now = Date.now()) {
  if (isPendingIntake(lead) || !['UNBOOKED', 'FOLLOWING'].includes(lead.status)) return false;
  if (status !== 'ALL' && lead.status !== status) return false;
  if (date === 'ALL') return true;
  const last = lastContactAt(lead);
  if (!last) return true;
  const days = calendarDay(now) - calendarDay(last);
  return days >= (date === 'TODAY' ? 1 : Number(date));
}
