import { ApiError, type BranchInfo, type FoodOrder } from '../member/api';

/** In-store staff page API. Auth is the X-Staff-Id stub (see apps/api auth.guards). */
export interface StaffMe {
  id: string;
  name: string;
  tenantName: string;
  role: { name: string; permissions: string[] };
  branches: { id: string; name: string }[];
}

export type BookingStatus = 'BOOKED' | 'CANCELLED' | 'REDEEMED';
export interface RosterRow {
  id: string;
  status: BookingStatus;
  paymentSource: 'WALLET' | 'MEMBERSHIP';
  cancelReason: string | null;
  createdAt: string;
  member: { id: string; name: string; phone: string };
}
export interface DaySession {
  id: string;
  startAt: string;
  minutes: number;
  status: 'NORMAL' | 'CANCELLED';
  course: string;
  courseType: 'GROUP' | 'PRIVATE';
  category: { code: string; name: string };
  coach: { id: string; name: string; avatarUrl: string | null };
  room: { name: string; tier: 'OPEN' | 'VIP' };
  capacity: number;
  bookedCount: number;
  minSize: number;
  bookings: RosterRow[];
}
export interface DaySessions { date: string; timezone: string; sessions: DaySession[] }
export type CounterOrder = FoodOrder & { member: { name: string; phone: string } };

export interface StaffContractVersion { id: string; version: number; title: string; body: string; publishedAt: string; publishedBy: string; passPlanId?: string | null }
export interface ContractScope {
  /** null = 會員規章 (general member rules) */
  passPlan: { id: string; code: string; name: string; contractMonths: number | null; monthlyPrice: string | null; active: boolean } | null;
  current: StaffContractVersion | null;
  history: { id: string; version: number; title: string; publishedAt: string; publishedBy: string; signedCount: number }[];
}
export interface ContractList { canEdit: boolean; scopes: ContractScope[] }

export interface StaffApiConfig { apiUrl: string; tenantId: string; branchId: string; staffId: string }

export function createStaffApi(cfg: StaffApiConfig) {
  async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(cfg.apiUrl + path, {
        ...init,
        headers: { 'X-Tenant-Id': cfg.tenantId, 'X-Staff-Id': cfg.staffId, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
        cache: 'no-store',
      });
    } catch {
      throw new ApiError(0, 'NETWORK', 'network error');
    }
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON error page */
    }
    if (!res.ok) throw new ApiError(res.status, body?.code ?? `HTTP_${res.status}`, body?.message ?? res.statusText);
    return body as T;
  }
  const b = encodeURIComponent(cfg.branchId);
  const q = (date?: string) => (date ? `?date=${date}` : '');
  const post = <T,>(path: string, body?: unknown) => req<T>(path, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
  return {
    me: () => req<StaffMe>('/admin/me'),
    branch: () => req<BranchInfo>(`/branches/${b}`),
    sessions: (date?: string) => req<DaySessions>(`/admin/branches/${b}/sessions${q(date)}`),
    orders: (date?: string) => req<CounterOrder[]>(`/admin/branches/${b}/orders${q(date)}`),
    redeem: (bookingId: string) => post(`/admin/bookings/${encodeURIComponent(bookingId)}/redeem`),
    cancelSession: (sessionId: string) => post<{ sessionId: string; refunded: number }>(`/admin/sessions/${encodeURIComponent(sessionId)}/cancel`),
    orderReady: (orderId: string) => post(`/admin/orders/${encodeURIComponent(orderId)}/ready`),
    orderPickedUp: (orderId: string) => post(`/admin/orders/${encodeURIComponent(orderId)}/pick-up`),
    contracts: () => req<ContractList>('/admin/contracts'),
    contract: (id: string) => req<StaffContractVersion>(`/admin/contracts/${encodeURIComponent(id)}`),
    publishContract: (c: { passPlanId: string | null; title: string; body: string }) => post<StaffContractVersion>('/admin/contracts', c),
  };
}

export type StaffApi = ReturnType<typeof createStaffApi>;
