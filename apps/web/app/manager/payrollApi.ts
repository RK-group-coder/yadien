import { ApiError } from '../member/api';
import type { StaffApiConfig } from '../staff/staffApi';

export interface PayrollRule {
  baseSalary: number;
  perSession: number;
  perAttendee: number;
  updatedAt?: string;
}
export interface PayrollPreview {
  sessionCount: number;
  attendeeCount: number;
  baseSalary: number;
  sessionAmount: number;
  attendeeAmount: number;
  total: number;
  cutoffAt: string;
  previewToken: string;
}
export interface PayrollSettlement extends Omit<PayrollPreview, 'previewToken'> {
  id: string;
  month: string;
  perSession: number;
  perAttendee: number;
  finalizedAt: string;
  timezone: string;
  currency: 'TWD';
  policy: string;
}
export interface PayrollItem {
  coach: { id: string; name: string; type: string };
  rule: PayrollRule | null;
  preview: PayrollPreview;
  settlement: PayrollSettlement | null;
  configured: boolean;
}
export interface PayrollMonth {
  month: string;
  timezone: string;
  currency: 'TWD';
  policy: string;
  canFinalize: boolean;
  coaches: PayrollItem[];
}

export function createPayrollApi(config: StaffApiConfig) {
  const base = `${config.apiUrl.replace(/\/$/, '')}/admin/branches/${encodeURIComponent(config.branchId)}/coach-payroll`;
  async function request<T>(suffix: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetch(base + suffix, {
        ...init, cache: 'no-store',
        headers: { 'X-Tenant-Id': config.tenantId, 'X-Staff-Id': config.staffId,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new ApiError(0, 'NETWORK', '網路連線失敗，請再試一次');
    }
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(response.status, body?.code ?? `HTTP_${response.status}`, body?.message ?? '無法取得結算資料');
    return body as T;
  }
  return {
    month: (month: string, signal?: AbortSignal) => request<PayrollMonth>(`?month=${encodeURIComponent(month)}`, { signal }),
    saveRule: (coachId: string, rule: Omit<PayrollRule, 'updatedAt'>) => request<unknown>(`/${encodeURIComponent(coachId)}/rule`, { method: 'PUT', body: JSON.stringify(rule) }),
    finalize: (coachId: string, month: string, previewToken: string) => request<unknown>(`/${encodeURIComponent(coachId)}/finalize`, { method: 'POST', body: JSON.stringify({ month, previewToken }) }),
  };
}
