export interface CoachApiConfig { apiUrl: string; tenantId: string; branchId: string; staffId: string }
export interface CoachMe {
  staff: { id: string; name: string };
  coach: { id: string; name: string; type: 'STAFF' | 'FREELANCE'; avatarUrl: string | null; photoUrl: string | null; categories: { id: string; name: string }[] };
  tenantName: string;
  branches: { id: string; name: string; timezone: string }[];
}
export type Attendance = 'BOOKED' | 'CANCELLED' | 'REDEEMED';
export interface CoachSession {
  id: string; startAt: string; minutes: number; status: 'NORMAL' | 'CANCELLED'; course: string;
  courseType: 'GROUP' | 'PRIVATE'; category: { code: string; name: string };
  room: { name: string; tier: string }; capacity: number; bookedCount: number;
  bookings: { id: string; status: Attendance; member: { id: string; name: string; phone: string } }[];
}
export interface CoachSessions { from: string; to: string; timezone: string; sessions: CoachSession[] }
export interface CoachStudent {
  id: string; name: string; phone: string; status: 'ACTIVE' | 'SUSPENDED'; lastSessionAt: string | null; nextSessionAt: string | null;
  attendedCount: number; bookedCount: number;
  history: { bookingId: string; status: Attendance; sessionStatus: 'NORMAL' | 'CANCELLED'; sessionId: string; startAt: string; minutes: number; course: string; courseType: string }[];
}
export interface CoachStudents { timezone: string; students: CoachStudent[] }
export interface CoachPayroll {
  month: string; timezone: string; currency: 'TWD'; policy: string;
  coach: { id: string; name: string; type: 'STAFF' | 'FREELANCE' };
  rule: { baseSalary: number; perSession: number; perAttendee: number; updatedAt: string } | null;
  configured: boolean;
  preview: { sessionCount: number; attendeeCount: number; baseSalary: number; sessionAmount: number; attendeeAmount: number; total: number; cutoffAt: string; previewToken: string };
  settlement: null | { id: string; month: string; baseSalary: number; perSession: number; perAttendee: number; sessionCount: number; attendeeCount: number; sessionAmount: number; attendeeAmount: number; total: number; cutoffAt: string; finalizedAt: string; timezone: string; currency: 'TWD'; policy: string };
}

export function createCoachApi(cfg: CoachApiConfig) {
  const branch = `/coach/branches/${encodeURIComponent(cfg.branchId)}`;
  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`${cfg.apiUrl.replace(/\/$/, '')}${path}`, { cache: 'no-store', signal, headers: { 'X-Tenant-Id': cfg.tenantId, 'X-Staff-Id': cfg.staffId } });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.message ?? '暫時無法讀取教練資料，請稍後重試。');
    return data as T;
  }
  async function post<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${cfg.apiUrl.replace(/\/$/, '')}${path}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Tenant-Id': cfg.tenantId, 'X-Staff-Id': cfg.staffId }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.message ?? '上傳失敗，請稍後重試。');
    return data as T;
  }
  return {
    uploadPhoto: (kind: 'avatar' | 'photo', base64: string) => post<{ kind: string; url: string }>('/coach/photo', { kind, base64 }),
    me: (signal?: AbortSignal) => get<CoachMe>('/coach/me', signal),
    sessions: (from: string, to: string, signal?: AbortSignal) => get<CoachSessions>(`${branch}/sessions?from=${from}&to=${to}`, signal),
    students: (signal?: AbortSignal) => get<CoachStudents>(`${branch}/students`, signal),
    payroll: (month: string, signal?: AbortSignal) => get<CoachPayroll>(`${branch}/payroll?month=${month}`, signal),
  };
}
