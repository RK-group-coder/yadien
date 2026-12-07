export const STAFF_PATHS = {
  sessions: '/staff/sessions',
  orders: '/staff/orders',
  bookings: '/staff/bookings',
  courses: '/staff/courses',
  'courses-items': '/staff/courses/items',
  'courses-coaches': '/staff/courses/coaches',
  'courses-rules': '/staff/courses/rules',
  members: '/staff/members',
  pos: '/staff/pos',
  'pos-sales': '/staff/pos/sales',
  'pos-products': '/staff/pos/products',
  insights: '/staff/insights',
  'insights-day': '/staff/insights/day',
  'insights-month': '/staff/insights/month',
  contracts: '/staff/contracts',
  accounts: '/staff/accounts',
  'accounts-roles': '/staff/accounts/roles',
  marketing: '/staff/marketing',
  settings: '/staff/settings',
} as const;

export type StaffRoute = keyof typeof STAFF_PATHS;
export type StaffTab = 'sessions' | 'orders' | 'bookings' | 'courses' | 'members' | 'pos' | 'marketing' | 'insights' | 'settings' | 'contracts' | 'accounts';

export function staffRouteFromPath(pathname: string): StaffRoute | null {
  const path = pathname.replace(/\/$/, '') || '/';
  return (Object.keys(STAFF_PATHS) as StaffRoute[]).find((key) => STAFF_PATHS[key] === path) ?? null;
}

export function staffTabFromRoute(route: StaffRoute): StaffTab {
  return route.split('-')[0] as StaffTab;
}
