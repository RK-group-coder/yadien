export type Strokes = number[][][];
export type ContractPreview = {
  title: string; body: string; digest: string; versionId: string; version: number;
  fields: Record<string, string>;
};
export type LeadStatus = "UNBOOKED" | "UNVISITED" | "FOLLOWING" | "CONVERTED";
export type LeadSource = 'STORE' | 'WI' | 'BR' | 'OTHER';
export const sourceName: Record<LeadSource, string> = { STORE: '店內名單', WI: 'wi', BR: 'Br', OTHER: '其他' };
export const isPendingIntake = (lead: Pick<Lead, 'intake' | 'contactedAt'>) => lead.intake && !lead.contactedAt;
export type Lead = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  note: string;
  source: LeadSource | null;
  intake: boolean;
  contactedAt: string | null;
  status: LeadStatus;
  ownerId: string;
  memberId: string | null;
  followUpAt: string | null;
  createdAt: string;
  visits: { id: string; note: string; visitedAt: string }[];
  contacts: { id: string; contactedAt: string; staffName: string; note?: string; outcome?: string }[];
  attachments: {
    id: string;
    kind: string;
    name: string;
    mime: string;
    createdAt: string;
  }[];
  contract: {
    id: string;
    signedAt: string;
    agreedPrice: string;
    planName: string;
  } | null;
};
export type Plan = {
  id: string;
  name: string;
  code: string;
  monthlyPrice: string | null;
  contractMonths: number | null;
  entitlements: {
    id: string;
    perMonth: number | null;
    category: { name: string };
  }[];
  terms: { id: string; title: string; body: string; version: number } | null;
};
export type ToRequest = {
  id: string;
  leadId: string;
  requesterId: string;
  planId: string;
  planName: string;
  listPrice: string;
  offerPrice: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "USED";
  reply: string | null;
  createdAt: string;
  reviewedAt: string | null;
  readAt: string | null;
  lead: { name: string };
};
export type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  status: string;
  memberships: {
    id: string;
    contractEnd: string | null;
    contractStart: string;
    status: string;
    paidThrough: string | null;
    passPlan: { name: string };
  }[];
};
export type Renewal = {
  memberId: string;
  name: string;
  phone: string;
  planName: string;
  endAt: string;
};
export type Workspace = {
  me: { id: string; name: string; role: { name: string } };
  branch: { name: string; timezone?: string };
  manager: boolean;
  plans: Plan[];
  leads: Lead[];
  customers: Customer[];
  requests: ToRequest[];
  renewals: Renewal[];
  metrics: null | {
    inside: number;
    visits: number;
    revenue: string;
    signed: number;
    sessions: number;
    appointments: number;
    pending: number;
    renewals: number;
    trend?: { timezone: string; from: string; through: string; days: { date: string; visits: number; revenue: string }[] };
  };
  refreshedAt: string;
};
export type Agreement = {
  id: string;
  planName: string;
  title: string;
  terms: string;
  listPrice: string;
  agreedPrice: string;
  signerName: string;
  signature: Strokes;
  signedAt: string;
};
export const statusName: Record<LeadStatus, string> = {
  UNBOOKED: "未預約",
  UNVISITED: "未參觀",
  FOLLOWING: "追蹤中",
  CONVERTED: "成交",
};
export const requestName = {
  PENDING: "待主管審核",
  APPROVED: "已核准",
  REJECTED: "未核准",
  USED: "已使用",
};
export const money = (value: string | number | null) =>
  value === null
    ? "待定價"
    : new Intl.NumberFormat("zh-TW", {
        style: "currency",
        currency: "TWD",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }).format(Number(value));
export const day = (value: string | null) =>
  value
    ? new Date(value).toLocaleDateString("zh-TW", {
        timeZone: "Asia/Taipei",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
    : "—";
export const time = (value: string) =>
  new Date(value).toLocaleString("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
