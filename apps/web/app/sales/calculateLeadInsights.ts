import { calendarDay, matchesContactFilters } from './contactFilters';
import { isPendingIntake, type Lead } from './types';

/** Source: GET /sales/branches/:branchId, already tenant/branch/owner scoped.
 * sales_lead = current stock; sales_lead_contact = events; sales_agreement.signed_at = signed deals.
 * Never infer historical conversion dates from updatedAt or treat contact attempts as connected calls.
 * Snapshot clock = response.refreshedAt. Windows include today and use Asia/Taipei calendar dates.
 */
export function leadInsights(input: Lead[], days: 7 | 30, now: number) {
  const leads = input.filter(l => !isPendingIntake(l));
  const end = calendarDay(now), start = end - days + 1;
  const trend = Array.from({ length: days }, (_, i) => ({ date: new Date((start + i) * 86400000).toISOString().slice(0, 10), contacts: 0, signed: 0 }));
  const seen = new Set<string>(), signedIds = new Set<string>(), reached = new Set<string>();
  let attempts = 0, connected = 0, signed = 0;
  for (const lead of leads) {
    for (const event of lead.contacts ?? []) {
      const timestamp = Date.parse(event.contactedAt);
      if (!Number.isFinite(timestamp) || timestamp > now || seen.has(event.id)) continue;
      seen.add(event.id);
      const index = calendarDay(timestamp) - start;
      if (index < 0 || index >= days) continue;
      trend[index].contacts++; attempts++; reached.add(lead.id);
      if (event.outcome === 'CONNECTED') connected++;
    }
    if (lead.contract && !signedIds.has(lead.contract.id)) {
      signedIds.add(lead.contract.id);
      const timestamp = Date.parse(lead.contract.signedAt);
      if (Number.isFinite(timestamp) && timestamp <= now) {
        const index = calendarDay(timestamp) - start;
        if (index >= 0 && index < days) { trend[index].signed++; signed++; }
      }
    }
  }
  const following = leads.filter(l => l.status === 'FOLLOWING');
  return {
    total: leads.length, attempts, contactedLeads: reached.size, connected, signed,
    converted: leads.filter(l => l.status === 'CONVERTED').length,
    legacyConverted: leads.filter(l => l.status === 'CONVERTED' && !l.contract).length,
    following: following.length,
    due: following.filter(l => l.followUpAt && Date.parse(l.followUpAt) <= now).length,
    noSchedule: following.filter(l => !l.followUpAt).length,
    stale21: leads.filter(l => matchesContactFilters(l, '21', 'ALL', now)).length,
    trend,
  };
}
