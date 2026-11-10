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
export interface ContractList { canEdit: boolean; fields: { key: string; description: string }[]; scopes: ContractScope[] }

// ---------- 課程管理 ----------
export type CourseType = 'GROUP' | 'PRIVATE';
export interface AdminCourse {
  id: string; name: string; type: CourseType; defaultMinutes: number; defaultCapacity: number | null; defaultMinSize: number;
  description: string | null; active: boolean; upcomingSessions: number; prices: { roomTier: 'OPEN' | 'VIP'; price: string | null }[];
}
export interface AdminCategory { id: string; code: string; name: string; courses: AdminCourse[] }
export interface AdminRoom { id: string; name: string; tier: 'OPEN' | 'VIP'; capacity: number }
export interface AdminCoach { id: string; name: string; type: 'STAFF' | 'FREELANCE'; avatarUrl: string | null; categoryIds: string[] }
export interface CourseCatalog { canEdit: boolean; categories: AdminCategory[]; rooms: AdminRoom[]; coaches: AdminCoach[] }
export interface CourseInput { name: string; categoryId: string; type: CourseType; defaultMinutes: number; defaultCapacity: number | null; defaultMinSize: number; description: string | null; active: boolean }
export interface ScheduleSession {
  id: string; startAt: string; minutes: number; status: 'NORMAL' | 'CANCELLED'; capacity: number; bookedCount: number; minSize: number; seriesId: string | null;
  publishAt: string; bookingOpenAt: string;
  course: { id: string; name: string; type: CourseType; categoryId: string };
  coach: { id: string; name: string; avatarUrl: string | null; type: 'STAFF' | 'FREELANCE' };
  /** set when this class is taught by a substitute (代課): the coach originally scheduled */
  originalCoach: { id: string; name: string } | null;
  room: { id: string; name: string; tier: 'OPEN' | 'VIP' };
}
export interface Schedule { from: string; days: number; timezone: string; sessions: ScheduleSession[]; rentals: RoomRentalRow[] }
export interface ScheduleInput { branchId: string; courseId: string; coachId: string; roomId: string; date: string; time: string; minutes?: number; capacity?: number; minSize?: number; repeatWeeks: number; weekdays?: number[]; repeatRule?: 'FOLLOW' | 'SAME_AS_FIRST' }
export interface ScheduleResult { seriesId: string | null; created: { id: string; startAt: string }[]; skipped: { startAt: string; reason: string }[] }
export interface SessionPatch { coachId?: string; roomId?: string; capacity?: number; minSize?: number; date?: string; time?: string; minutes?: number }
export type RuleKey = 'bookingOpenDays' | 'publishDays' | 'cancelDeadlineHours';
export interface BookingRules { effective: Record<RuleKey, number> & { timezone: string }; tenant: Record<RuleKey, number>; branch: Record<RuleKey, number | null> }

export interface CoachRow {
  id: string; name: string; type: 'STAFF' | 'FREELANCE'; active: boolean; avatarUrl: string | null; photoUrl: string | null;
  hasStaffAccount: boolean; categoryIds: string[]; upcomingSessions: number; next7Days: number;
}
export interface CoachList { canEdit: boolean; categories: { id: string; name: string }[]; coaches: CoachRow[] }
export interface CoachInput { name: string; type: 'STAFF' | 'FREELANCE'; categoryIds: string[]; active: boolean }

// ---------- 預約列表・會員清單 ----------
export interface BookingListRow {
  id: string; status: BookingStatus; noShow: boolean; createdAt: string; cancelledAt: string | null; cancelReason: string | null;
  payment: { source: 'WALLET' | 'MEMBERSHIP'; name: string };
  member: { id: string; name: string; phone: string };
  session: { id: string; startAt: string; minutes: number; status: 'NORMAL' | 'CANCELLED'; course: string; courseType: CourseType; coach: string };
}
export interface BookingList { from: string; to: string; by: 'start' | 'created'; timezone: string; stats: { total: number; active: number; cancelled: number; attended: number; noShow: number }; rows: BookingListRow[] }
export type MemberFilter = 'all' | 'active' | 'suspended' | 'plan' | 'unpaid';
export interface MemberListRow {
  id: string; name: string; phone: string; email?: string | null; customFields?: Record<string, string | number>; status: 'ACTIVE' | 'SUSPENDED'; createdAt: string;
  membership: { plan: string; paidThrough: string | null; contractEnd: string | null; billingMode: 'RECURRING' | 'MANUAL' } | null;
  wallets: { name: string; balance: number; expiresAt: string }[];
  lastBooking: { startAt: string; course: string } | null;
  lastVisit: string | null; inside: boolean;
}
export interface MemberList { counts: Record<MemberFilter, number>; total: number; page: number; pageSize: number; rows: MemberListRow[] }

// ---------- 角色與帳號 ----------
export interface PermissionDef { key: string; label: string; group: string }
export interface RoleRow { id: string; name: string; permissions: string[]; owner: boolean; staffCount: number }
export interface RoleList { canEdit: boolean; permissions: PermissionDef[]; roles: RoleRow[] }
export interface StaffAccount {
  id: string; name: string; email: string; active: boolean;
  role: { id: string; name: string; owner: boolean }; branches: { id: string; name: string }[];
  coach: { id: string; name: string; type: 'STAFF' | 'FREELANCE' } | null;
}
export interface StaffAccountList { canEdit: boolean; me: string; branches: { id: string; name: string }[]; roles: { id: string; name: string }[]; staff: StaffAccount[] }
export interface StaffAccountInput { name: string; email: string; roleId: string; branchIds: string[]; active: boolean }

// ---------- 銷售・POS ----------
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER';
export type SaleItemKind = 'PRODUCT' | 'TICKET_PLAN' | 'PASS_PLAN';
export interface PosCatalog {
  canManage: boolean;
  categories: { id: string; name: string }[];
  products: { id: string; name: string; price: string; active: boolean; categoryId: string | null }[];
  ticketPlans: { id: string; name: string; credits: number; price: string | null; validDays: number; ticketType: { name: string; category: { name: string } | null } }[];
  passPlans: { id: string; name: string; monthlyPrice: string | null; contractMonths: number | null; billingMode: 'RECURRING' | 'MANUAL' }[];
}
export interface SaleRow {
  id: string; createdAt: string; subtotal: string; discount: string; total: string; paymentMethod: PaymentMethod; note: string | null; staffName?: string;
  member: { id: string; name: string; phone: string } | null;
  items: { id: string; kind: SaleItemKind; name: string; unitPrice: string; qty: number }[];
}
export interface DaySales { date: string; onlyMine: boolean; count: number; total: number; byMethod: Record<PaymentMethod, number>; sales: SaleRow[] }
export interface CheckoutInput { memberId: string | null; items: { kind: SaleItemKind; refId: string; qty: number }[]; discount: number; paymentMethod: PaymentMethod; note?: string; couponCode?: string }

// ---------- 會員管理・代約 ----------
export interface MemberDetail {
  id: string; name: string; phone: string; email: string | null; note: string | null; status: 'ACTIVE' | 'SUSPENDED'; createdAt: string; visitCount: number;
  customFields: Record<string, string | number>; fields: MemberFieldDef[]; transfers: MemberTransferRow[];
  memberships: {
    id: string; status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'EXPIRED'; contractStart: string; contractEnd: string | null; paidThrough: string | null; billingMode: 'RECURRING' | 'MANUAL';
    passPlan: { id: string; name: string; monthlyPrice: string | null };
    leaves: { id: string; startDate: string; endDate: string; endedAt: string | null; days: number | null; reason: string | null }[];
  }[];
  wallets: { id: string; balance: number; expiresAt: string; createdAt: string; usable: boolean; ticketType: { name: string }; ticketPlan: { name: string; credits: number } | null }[];
  bookings: { id: string; status: BookingStatus; paymentSource: 'WALLET' | 'MEMBERSHIP'; session: { startAt: string; course: { name: string }; coach: { name: string } } }[];
  sales: { id: string; createdAt: string; total: string; paymentMethod: PaymentMethod; items: { name: string; qty: number }[] }[];
}
export interface MemberInput { name: string; phone: string; email?: string | null; note?: string | null; status?: 'ACTIVE' | 'SUSPENDED'; customFields?: Record<string, string | number | null> }
export interface PayOption { paymentSource: 'WALLET' | 'MEMBERSHIP'; id: string; label: string; detail: string; ok: boolean; reason?: string }
export type ProxyPay = { paymentSource: 'WALLET'; walletId: string } | { paymentSource: 'MEMBERSHIP'; membershipId: string };

// ---------- 入館・流量 ----------
export interface InsideVisit { id: string; enteredAt: string; source: 'COUNTER' | 'CLASS'; member: { id: string; name: string; phone: string } }
export interface Inside { count: number; maxStayHours: number; visits: InsideVisit[] }
export interface MemberHit { id: string; name: string; phone: string; status: 'ACTIVE' | 'SUSPENDED'; openVisit: { id: string; branchId: string; enteredAt: string } | null }
export interface TrafficDay {
  date: string; timezone: string; isToday: boolean; maxStayHours: number; visits: number; uniqueMembers: number;
  peak: { inside: number; at: string | null }; avgStayMinutes: number | null; sources: { COUNTER: number; CLASS: number };
  compare: { date: string; visits: number; uniqueMembers: number; visitsChangePct: number | null; uniqueChangePct: number | null; timeline: number[] };
  timeline: { at: string; inside: number }[]; hourly: { hour: number; entries: number }[];
}
export interface TrafficMonth {
  month: string; timezone: string; isCurrent: boolean; daysElapsed: number; visits: number; uniqueMembers: number; avgPerDay: number;
  avgStayMinutes: number | null; busiestDay: { date: string; visits: number } | null; peak: { inside: number; date: string | null };
  newMembers: number; returningMembers: number; sources: { COUNTER: number; CLASS: number };
  compare: { month: string; sameSpan: boolean; visits: number; uniqueMembers: number; visitsChangePct: number | null; uniqueChangePct: number | null };
  daily: { date: string; visits: number; uniqueMembers: number; peak: number; future: boolean }[];
  weekdayHour: number[][]; topMembers: { id: string; name: string; visits: number }[];
}

// ---------- 系統設定 ----------
export type ReceiptMode = 'NONE' | 'RECEIPT_INVOICE' | 'RECEIPT_ONLY';
export interface Prefs {
  bookingCutoff: { mode: 'START' | 'END' | 'BEFORE'; minutes: number };
  repeatRule: 'FOLLOW' | 'SAME_AS_FIRST';
  autoCancel: { enabled: boolean; hoursBefore: number };
  reminder: { enabled: boolean; hoursBefore: number };
  notify: { bookingConfirmed: boolean; bookingCancelled: boolean; sessionCancelled: boolean; substitute: boolean };
  receipts: { sale: ReceiptMode; topup: ReceiptMode; pass: ReceiptMode; checkin: ReceiptMode };
  courseImage: 'COURSE' | 'COACH';
}
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };
export interface BranchProfile { id: string; name: string; address: string | null; phone: string | null; openHours: string | null; intro: string | null }
export type FieldType = 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT';
export interface MemberFieldDef { id: string; key: string; label: string; type: FieldType; options: string[]; required: boolean; active: boolean; sortOrder: number }
export interface FieldDefInput { label: string; type: FieldType; options: string[]; required: boolean; active: boolean }
export interface MemberTransferRow {
  id: string; kind: 'WALLET' | 'MEMBERSHIP'; createdAt: string; credits: number | null; note: string | null; direction: 'IN' | 'OUT';
  from: { id: string; name: string }; to: { id: string; name: string }; item: string; staff: string;
}

// ---------- 場租 ----------
export interface RoomRentalRow { id: string; startAt: string; endAt: string; renterName: string; renterPhone: string | null; fee: string | null; note: string | null; room: { id: string; name: string } }
export interface RentalInput { roomId: string; date: string; start: string; end: string; renterName: string; renterPhone?: string; fee?: number | null; note?: string }

// ---------- 行銷與通知 ----------
export type AudienceType = 'ALL' | 'ACTIVE_PLAN' | 'PLAN' | 'SESSION' | 'MEMBERS';
export interface Audience { type: AudienceType; ids?: string[]; reminderFor?: string }
export interface NotificationRow {
  id: string; title: string; body: string; channels: string[]; audience: Audience; sendAt: string; status: 'SCHEDULED' | 'SENT' | 'CANCELLED';
  sentAt: string | null; recipientCount: number; readCount: number; system: boolean; createdAt: string;
}
export interface NotificationList { canEdit: boolean; counts: Record<'SCHEDULED' | 'SENT' | 'CANCELLED', number>; notifications: NotificationRow[] }
export interface NotificationInput { title: string; body: string; channels: string[]; audience: Audience; sendAt?: string | null }
export interface BannerRow { id: string; title: string; subtitle: string | null; imageUrl: string | null; linkUrl: string | null; startsAt: string | null; endsAt: string | null; active: boolean; sortOrder: number }
export interface BannerInput { title: string; subtitle?: string | null; imageUrl?: string | null; linkUrl?: string | null; startsAt?: string | null; endsAt?: string | null; active?: boolean; sortOrder?: number }
export interface CouponRow {
  id: string; code: string; name: string; kind: 'PERCENT' | 'AMOUNT'; value: number; minSpend: number | null; startsAt: string | null; endsAt: string | null;
  usageLimit: number | null; usedCount: number; active: boolean; createdAt: string; stats: { orders: number; discount: number; revenue: number };
}
export interface CouponInput { code: string; name: string; kind: 'PERCENT' | 'AMOUNT'; value: number; minSpend: number | null; usageLimit: number | null; startsAt: string | null; endsAt: string | null; active: boolean }
export interface CouponCheck { couponId: string; code: string; name: string; kind: 'PERCENT' | 'AMOUNT'; value: number; discount: number }

export interface StaffApiConfig { apiUrl: string; tenantId: string; branchId: string; staffId: string }

export function createStaffApi(cfg: StaffApiConfig) {
  async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(cfg.apiUrl + path, {
        ...init,
        headers: { 'X-Tenant-Id': cfg.tenantId, 'X-Staff-Id': cfg.staffId, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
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
  const patch = <T,>(path: string, body: unknown) => req<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
  const id = encodeURIComponent;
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
    // 課程管理
    branchId: cfg.branchId,
    courses: () => req<CourseCatalog>(`/admin/branches/${b}/courses`),
    createCourse: (c: CourseInput) => post<AdminCourse>('/admin/courses', c),
    updateCourse: (courseId: string, c: Partial<CourseInput>) => patch<AdminCourse>(`/admin/courses/${id(courseId)}`, c),
    createCategory: (name: string) => post<{ id: string; code: string; name: string }>('/admin/course-categories', { name }),
    schedule: (from: string, days = 7) => req<Schedule>(`/admin/branches/${b}/schedule?from=${from}&days=${days}`),
    scheduleSessions: (input: Omit<ScheduleInput, 'branchId'>) => post<ScheduleResult>('/admin/schedule', { ...input, branchId: cfg.branchId }),
    updateSession: (sessionId: string, p: SessionPatch) => patch(`/admin/sessions/${id(sessionId)}`, p),
    rules: () => req<BookingRules>(`/admin/branches/${b}/rules`),
    updateRules: (p: Partial<Record<RuleKey, number | null>> & { applyToFuture?: boolean }) => patch<{ effective: BookingRules['effective']; sessionsUpdated: number }>(`/admin/branches/${b}/rules`, p),
    // 教練
    coaches: () => req<CoachList>(`/admin/branches/${b}/coaches`),
    createCoach: (c: CoachInput) => post<CoachRow>(`/admin/branches/${b}/coaches`, c),
    updateCoach: (coachId: string, c: Partial<CoachInput>) => patch<CoachRow>(`/admin/coaches/${id(coachId)}`, c),
    // 預約列表・會員清單
    bookingList: (o: { from: string; to: string; by: 'start' | 'created'; type?: CourseType }) =>
      req<BookingList>(`/admin/branches/${b}/bookings?from=${o.from}&to=${o.to}&by=${o.by}${o.type ? `&type=${o.type}` : ''}`),
    memberList: (o: { q?: string; filter?: MemberFilter; page?: number }) =>
      req<MemberList>(`/admin/member-list?filter=${o.filter ?? 'all'}&page=${o.page ?? 1}${o.q ? `&q=${encodeURIComponent(o.q)}` : ''}`),
    // 角色與帳號
    roles: () => req<RoleList>('/admin/roles'),
    createRole: (r: { name: string; permissions: string[] }) => post<RoleRow>('/admin/roles', r),
    updateRole: (roleId: string, r: Partial<{ name: string; permissions: string[] }>) => patch<RoleRow>(`/admin/roles/${id(roleId)}`, r),
    staffAccounts: () => req<StaffAccountList>('/admin/staff'),
    createStaff: (s: StaffAccountInput) => post<StaffAccount>('/admin/staff', s),
    updateStaff: (staffId: string, s: Partial<StaffAccountInput>) => patch<StaffAccount>(`/admin/staff/${id(staffId)}`, s),
    // 銷售・POS
    posCatalog: () => req<PosCatalog>('/admin/pos/catalog'),
    createProduct: (p: { name: string; price: number; categoryId: string | null; active?: boolean }) => post('/admin/products', p),
    updateProduct: (productId: string, p: Partial<{ name: string; price: number; categoryId: string | null; active: boolean }>) => patch(`/admin/products/${id(productId)}`, p),
    createProductCategory: (name: string) => post<{ id: string; name: string }>('/admin/product-categories', { name }),
    checkout: (c: CheckoutInput, key: string) =>
      req<SaleRow>('/admin/sales', { method: 'POST', body: JSON.stringify({ ...c, branchId: cfg.branchId }), headers: { 'Idempotency-Key': key } as HeadersInit }),
    daySales: (date?: string) => req<DaySales>(`/admin/branches/${b}/sales${q(date)}`),
    // 會員管理・代約
    memberDetail: (memberId: string) => req<MemberDetail>(`/admin/members/${id(memberId)}`),
    createMember: (m: MemberInput) => post<{ id: string; name: string }>('/admin/members', m),
    updateMember: (memberId: string, m: Partial<MemberInput>) => patch(`/admin/members/${id(memberId)}`, m),
    startLeave: (membershipId: string, endDate: string, reason?: string) => post(`/admin/memberships/${id(membershipId)}/leave`, { endDate, reason }),
    endLeave: (membershipId: string) => post<{ days: number; contractEnd: string | null }>(`/admin/memberships/${id(membershipId)}/resume`),
    paymentOptions: (memberId: string, sessionId: string) => req<{ options: PayOption[] }>(`/admin/members/${id(memberId)}/payment-options?sessionId=${id(sessionId)}`),
    proxyBook: (memberId: string, sessionId: string, pay: ProxyPay, key: string) =>
      req('/admin/bookings', { method: 'POST', body: JSON.stringify({ memberId, sessionId, ...pay }), headers: { 'Idempotency-Key': key } as HeadersInit }),
    proxyPrivate: (body: { memberId: string; courseId: string; coachId: string; roomId: string; date: string; time: string; minutes?: number } & ProxyPay, key: string) =>
      req('/admin/private-bookings', { method: 'POST', body: JSON.stringify({ ...body, branchId: cfg.branchId }), headers: { 'Idempotency-Key': key } as HeadersInit }),
    // 預約管理
    cancelBooking: (bookingId: string) => post<{ id: string; status: BookingStatus }>(`/admin/bookings/${id(bookingId)}/cancel`),
    // 會員欄位・轉讓・匯出
    memberFields: () => req<MemberFieldDef[]>('/admin/member-fields'),
    createMemberField: (f: FieldDefInput) => post<MemberFieldDef>('/admin/member-fields', f),
    updateMemberField: (fieldId: string, f: Partial<FieldDefInput> & { sortOrder?: number }) => patch<MemberFieldDef>(`/admin/member-fields/${id(fieldId)}`, f),
    transferWallet: (walletId: string, toMemberId: string, credits: number, note?: string) => post(`/admin/wallets/${id(walletId)}/transfer`, { toMemberId, credits, note }),
    transferMembership: (membershipId: string, toMemberId: string, note?: string) => post(`/admin/memberships/${id(membershipId)}/transfer`, { toMemberId, note }),
    exportMembers: async (o: { q?: string; filter?: MemberFilter }) => {
      const res = await fetch(`${cfg.apiUrl}/admin/member-list.csv?filter=${o.filter ?? 'all'}${o.q ? `&q=${encodeURIComponent(o.q)}` : ''}`, { headers: { 'X-Tenant-Id': cfg.tenantId, 'X-Staff-Id': cfg.staffId }, cache: 'no-store' })
        .catch(() => { throw new ApiError(0, 'NETWORK', 'network error'); });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.code ?? `HTTP_${res.status}`, body?.message ?? res.statusText);
      }
      return res.blob();
    },
    // 系統設定
    prefs: () => req<Prefs>('/admin/settings/prefs'),
    updatePrefs: (p: DeepPartial<Prefs>) => patch<Prefs>('/admin/settings/prefs', p),
    branchProfile: () => req<BranchProfile>(`/admin/branches/${b}/info`),
    updateBranchProfile: (p: Partial<Omit<BranchProfile, 'id'>>) => patch<BranchProfile>(`/admin/branches/${b}/info`, p),
    runAutomation: () => post<{ autoCancelled: number; reminders: number; delivered: number }>('/admin/automation/run'),
    // 場租
    createRental: (r: RentalInput) => post<RoomRentalRow>('/admin/rentals', { ...r, branchId: cfg.branchId }),
    cancelRental: (rentalId: string) => post(`/admin/rentals/${id(rentalId)}/cancel`),
    // 行銷與通知
    notifications: () => req<NotificationList>('/admin/notifications'),
    previewAudience: (audience: Audience) => post<{ count: number }>('/admin/notifications/preview', { audience }),
    createNotification: (n: NotificationInput) => post<NotificationRow>('/admin/notifications', n),
    cancelNotification: (nid: string) => post(`/admin/notifications/${id(nid)}/cancel`),
    banners: () => req<{ canEdit: boolean; banners: BannerRow[] }>('/admin/banners'),
    createBanner: (x: BannerInput) => post<BannerRow>('/admin/banners', x),
    updateBanner: (bannerId: string, x: Partial<BannerInput>) => patch<BannerRow>(`/admin/banners/${id(bannerId)}`, x),
    coupons: () => req<{ canEdit: boolean; coupons: CouponRow[] }>('/admin/coupons'),
    createCoupon: (c: CouponInput) => post<CouponRow>('/admin/coupons', c),
    updateCoupon: (couponId: string, c: Partial<CouponInput>) => patch<CouponRow>(`/admin/coupons/${id(couponId)}`, c),
    checkCoupon: (code: string, subtotal: number) => req<CouponCheck>(`/admin/coupons/check?code=${encodeURIComponent(code)}&subtotal=${subtotal}`),
    // 入館・流量
    searchMembers: (q: string) => req<MemberHit[]>(`/admin/members?q=${encodeURIComponent(q)}`),
    inside: () => req<Inside>(`/admin/branches/${b}/visits/inside`),
    checkIn: (memberId: string) => post<{ id: string }>(`/admin/branches/${b}/visits`, { memberId }),
    checkOut: (visitId: string) => post<{ id: string; stayMinutes: number }>(`/admin/visits/${id(visitId)}/exit`),
    trafficDay: (date?: string) => req<TrafficDay>(`/admin/branches/${b}/traffic/day${q(date)}`),
    trafficMonth: (month?: string) => req<TrafficMonth>(`/admin/branches/${b}/traffic/month${month ? `?month=${month}` : ''}`),
  };
}

export type StaffApi = ReturnType<typeof createStaffApi>;
