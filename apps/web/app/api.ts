export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export interface SessionRow {
  id: string;
  startAt: string;
  minutes: number;
  course: string;
  category: { code: string; name: string };
  coach: { name: string; type: 'STAFF' | 'FREELANCE' };
  room: { name: string; tier: 'OPEN' | 'VIP' };
  capacity: number;
  seatsLeft: number;
  bookingOpen: boolean;
  bookingOpenAt: string;
}

export interface Me {
  member: { id: string; name: string } | null;
  wallets: { id: string; balance: number; expiresAt: string; ticketType: { name: string } }[];
  memberships: { id: string; passPlan: { name: string } }[];
  bookings: { id: string; sessionId: string }[];
}

export function headers(tenantId: string, memberId?: string): Record<string, string> {
  const h: Record<string, string> = { 'X-Tenant-Id': tenantId };
  if (memberId) h['X-Member-Id'] = memberId;
  return h;
}
