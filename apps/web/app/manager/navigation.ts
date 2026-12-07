import { STAFF_PATHS, type StaffRoute } from '../staff/routes';
import type { SalesView } from '../sales/SalesApp';

export const MANAGER_SALES_VIEWS: SalesView[] = ['overview', 'newLeads', 'leads', 'contacts', 'customers', 'renewals', 'to', 'inbox'];
export type ManagerSection = SalesView | 'payroll';
export function managerLocation(params: URLSearchParams): { section: ManagerSection | null; route: StaffRoute } {
  const section = params.get('section');
  const requested = params.get('view') ?? 'sessions';
  const route = Object.hasOwn(STAFF_PATHS, requested) ? requested as StaffRoute : 'sessions';
  return { section: section === 'staff' ? null : section === 'payroll' ? 'payroll' : MANAGER_SALES_VIEWS.includes(section as SalesView) ? section as SalesView : 'overview', route };
}
export function managerUrl(search: string, section: ManagerSection | null, route: StaffRoute) {
  const params = new URLSearchParams(search);
  params.delete('motion');
  params.set('section', section ?? 'staff');
  if (section === null) params.set('view', route); else params.delete('view');
  return `/manager?${params}`;
}
