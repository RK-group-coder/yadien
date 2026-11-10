/** Typed client for the API endpoints the member app uses. */

export interface Category { id: string; code: string; name: string }
export type CoachType = 'STAFF' | 'FREELANCE';

export interface BranchInfo {
  id: string;
  name: string;
  tenantName: string;
  timezone: string;
  bookingOpenDays: number;
  cancelDeadlineHours: number;
}

export interface SessionRow {
  id: string;
  startAt: string;
  minutes: number;
  courseId: string;
  course: string;
  courseType: 'GROUP' | 'PRIVATE';
  categoryId: string;
  category: { code: string; name: string };
  coach: { id: string; name: string; type: CoachType };
  room: { name: string; tier: 'OPEN' | 'VIP' };
  capacity: number;
  bookedCount: number;
  seatsLeft: number;
  bookingOpen: boolean;
  bookingOpenAt: string;
}

export interface CoachRow {
  id: string;
  name: string;
  type: CoachType;
  /** square headshot; null = show the initial */
  avatarUrl: string | null;
  /** 2:3 full-body photo for the profile card */
  photoUrl: string | null;
  categoryIds: string[];
}

export interface Quota {
  source: string;
  label: string;
  categoryId: string;
  category: { code: string; name: string };
  perMonth: number | null;
  used: number;
  remaining: number | null;
}

export interface Summary {
  member: { id: string; name: string; phone: string; status: 'ACTIVE' | 'SUSPENDED' } | null;
  timezone: string;
  period: string;
  memberships: {
    id: string;
    planName: string;
    planCode: string;
    monthlyPrice: string | null;
    contractMonths: number | null;
    billingMode: 'RECURRING' | 'MANUAL';
    contractStart: string;
    contractEnd: string | null;
    paidThrough: string | null;
    quotas: Quota[];
  }[];
  wallets: {
    id: string;
    name: string;
    categoryId: string | null;
    balance: number;
    expiresAt: string;
    plan: { name: string; credits: number; price: string | null } | null;
  }[];
  upcomingBookings: number;
}

export interface BookingRow {
  id: string;
  status: 'BOOKED' | 'CANCELLED' | 'REDEEMED';
  paymentSource: 'WALLET' | 'MEMBERSHIP';
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelDeadline: string;
  cancellable: boolean;
  session: {
    id: string;
    startAt: string;
    minutes: number;
    status: 'NORMAL' | 'CANCELLED';
    course: string;
    categoryId: string;
    category: { code: string; name: string };
    coach: { id: string; name: string; type: CoachType };
    room: { name: string; tier: 'OPEN' | 'VIP' };
    branch: { id: string; name: string };
  };
}

export interface MyBookings { upcoming: BookingRow[]; history: BookingRow[] }

export interface MenuItem {
  id: string;
  section: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
  /** false = sold out today */
  available: boolean;
}
export interface Menu { items: MenuItem[]; pickup: { prepMinutes: number; slots: string[] } }

export type FoodOrderStatus = 'PLACED' | 'READY' | 'PICKED_UP' | 'CANCELLED';
export interface FoodOrder {
  id: string;
  status: FoodOrderStatus;
  pickupAt: string;
  pickupCode: string;
  total: string;
  note: string | null;
  createdAt: string;
  cancellable: boolean;
  branch: { id: string; name: string };
  items: { menuItemId: string; name: string; unitPrice: string; qty: number }[];
}
export interface MyOrders { upcoming: FoodOrder[]; history: FoodOrder[] }
export interface PlaceOrder { pickupAt: string; items: { menuItemId: string; qty: number }[]; note?: string }

/** One published version of contract terms. */
export interface ContractTerms { id: string; version: number; title: string; body: string; publishedAt: string; publishedBy: string }
export type MembershipStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'EXPIRED';
/** 會員檔案 */
export interface Profile {
  member: { id: string; name: string; phone: string; status: 'ACTIVE' | 'SUSPENDED'; joinedAt: string };
  memberships: {
    id: string;
    status: MembershipStatus;
    plan: { id: string; name: string; code: string; monthlyPrice: string | null; contractMonths: number | null };
    contractStart: string;
    contractEnd: string | null;
    billingMode: 'RECURRING' | 'MANUAL';
    paidThrough: string | null;
    /** null = no signing record; `contract` is then the plan's current terms */
    signedAt: string | null;
    contract: ContractTerms | null;
    signedCopy: { id: string; signerName: string; signature: number[][][]; signedAt: string } | null;
    /** a newer version the store published after this member signed (applies to new sign-ups) */
    newerVersion: number | null;
  }[];
  /** 會員規章 */
  general: ContractTerms | null;
}

export type PaymentChoice =
  | { paymentSource: 'MEMBERSHIP'; membershipId: string }
  | { paymentSource: 'WALLET'; walletId: string };

/** An API failure with the server's stable error code (or NETWORK when no response came back). */
export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

export interface ApiConfig { apiUrl: string; tenantId: string; branchId: string; memberId: string }

export function createApi(cfg: ApiConfig) {
  async function req<T>(path: string, init: RequestInit = {}, member = false): Promise<T> {
    const headers: Record<string, string> = { 'X-Tenant-Id': cfg.tenantId, ...(init.headers as Record<string, string>) };
    if (member) headers['X-Member-Id'] = cfg.memberId;
    if (init.body) headers['Content-Type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(cfg.apiUrl + path, { ...init, headers, cache: 'no-store' });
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
  return {
    branch: () => req<BranchInfo>(`/branches/${b}`),
    categories: () => req<Category[]>('/course-categories'),
    coaches: () => req<CoachRow[]>(`/branches/${b}/coaches`),
    sessions: (date?: string) => req<SessionRow[]>(`/branches/${b}/sessions${date ? `?date=${date}` : ''}`),
    summary: () => req<Summary>(`/me/summary?branchId=${b}`, {}, true),
    bookings: () => req<MyBookings>('/me/bookings', {}, true),
    book: (sessionId: string, pay: PaymentChoice, idempotencyKey: string) =>
      req<{ id: string; status: string }>(
        '/bookings',
        { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ sessionId, ...pay }) },
        true,
      ),
    cancel: (bookingId: string) => req<BookingRow>(`/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: 'POST' }, true),
    menu: () => req<Menu>(`/branches/${b}/menu`),
    orders: () => req<MyOrders>('/me/orders', {}, true),
    placeOrder: (order: PlaceOrder, idempotencyKey: string) =>
      req<FoodOrder>(
        '/orders',
        { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ branchId: cfg.branchId, ...order }) },
        true,
      ),
    cancelOrder: (orderId: string) => req<FoodOrder>(`/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' }, true),
    profile: () => req<Profile>('/me/profile', {}, true),
  };
}

export type Api = ReturnType<typeof createApi>;
