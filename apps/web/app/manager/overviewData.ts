import { isPendingIntake, type Workspace } from '../sales/types';

export type Breakdown = { label: string; value: number; color: string };
/** Source: existing tenant/branch-scoped sales workspace. These are current stocks,
 * NOT sequential funnel stages or period conversion rates. Pending intake is exclusive.
 */
export function overviewBreakdowns(data: Pick<Workspace, 'leads' | 'requests' | 'renewals' | 'refreshedAt' | 'branch'>) {
  const leadGroups = [
    { key: 'INTAKE', label: '新名單・未聯絡', color: '#9d8874' },
    { key: 'UNBOOKED', label: '未預約', color: '#a9835d' },
    { key: 'UNVISITED', label: '未參觀', color: '#af995e' },
    { key: 'FOLLOWING', label: '追蹤中', color: '#74563f' },
    { key: 'CONVERTED', label: '已成交', color: '#788a77' },
  ];
  const leads = leadGroups.map(group => ({ ...group, value: data.leads.filter(lead => (isPendingIntake(lead) ? 'INTAKE' : lead.status) === group.key).length }));
  const requests = [
    { key: 'PENDING', label: '待審核', color: '#a9835d' },
    { key: 'APPROVED', label: '已核准・未使用', color: '#788a77' },
    { key: 'USED', label: '已使用', color: '#74563f' },
    { key: 'REJECTED', label: '未核准', color: '#90949a' },
  ].map(group => ({ ...group, value: data.requests.filter(request => request.status === group.key).length }));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: data.branch.timezone ?? 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(data.refreshedAt));
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const renewalGroups = [
    { label: '7 天內', color: '#74563f', value: 0 },
    { label: '8–14 天', color: '#a9835d', value: 0 },
    { label: '15 天以上', color: '#c0ab8b', value: 0 },
  ];
  // contractEnd is a database calendar date (@db.Date), not a timezone instant.
  for (const renewal of data.renewals) {
    const days = Math.round((Date.parse(`${renewal.endAt.slice(0, 10)}T00:00:00Z`) - todayMs) / 86400000);
    if (Number.isFinite(days) && days >= 0) renewalGroups[days <= 7 ? 0 : days <= 14 ? 1 : 2].value++;
  }
  return { leads, requests, renewals: renewalGroups };
}
