"use client";
import SearchSelect from "../components/SearchSelect";
import PillNavContent from "../components/PillNavContent";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import SwipeHeader from "./SwipeHeader";
import { workspaceDestination } from "./headerGesture";
import { useWorkspaceSessions } from "./WorkspaceSession";
import Signature, { SignatureDrawing } from "./Signature";
import ContractDocument, { ContractDownloads } from '../components/ContractDocument';
import StaffContracts from '../staff/StaffContracts';
import { createStaffApi } from '../staff/staffApi';
import NewLeads from './NewLeads';
import LeadInformation from './LeadInformation';
import LeadInsights from './LeadInsights';
import OperationsCharts from '../manager/OperationsCharts';
import ContactWorkspace from './ContactWorkspace';
import ContactHistory, { contactTime } from './ContactHistory';
import { contactDateLabels, lastContactAt, matchesContactFilters, type ContactDateFilter, type ContactStatusFilter } from './contactFilters';
import { SourceBadge, SourceField } from './LeadSource';
import { isPendingIntake } from './types';
import {
  IconHome,
  IconGroup,
  IconContract,
  IconTicket,
  IconCalendarCheck,
  IconArrow,
  IconReceipt,
  IconSearch,
  IconClock,
} from "../member/icons";
import { day, money, requestName, statusName, time } from "./types";
import type {
  Agreement,
  ContractPreview,
  Customer,
  Lead,
  Plan,
  Strokes,
  ToRequest,
  Workspace,
} from "./types";

export type SalesView =
  | "plans"
  | "sign"
  | "overview"
  | "leads"
  | "contacts"
  | "newLeads"
  | "customers"
  | "renewals"
  | "to"
  | "inbox"
  | "contracts";
type View = SalesView;
type Props = {
  apiUrl: string;
  tenantId: string;
  branchId: string;
  staffId: string;
  initialManager: boolean;
  internalPage: boolean;
  arrival?: "left" | "right";
  demo: boolean;
  embeddedView?: SalesView;
  onEmbeddedNavigate?: (view: SalesView) => void;
  registerLeaveGuard?: (guard: (() => boolean) | null) => void;
};
const titles: Record<View, string> = {
  plans: "選擇適合你的會員方案",
  sign: "確認方案・親筆簽署",
  overview: "館內營運總覽",
  leads: "名單資訊",
  contacts: "名單聯絡",
  newLeads: "新名單管理",
  customers: "服務客戶",
  renewals: "續約追蹤",
  to: "TO 降價申請",
  inbox: "申請與回覆",
  contracts: "合約範本與自動填入欄位",
};
const navLabels: Record<View, string> = {
  plans: "方案介紹",
  sign: "合約簽署",
  overview: "館內監測",
  leads: "名單資訊",
  contacts: "名單聯絡",
  newLeads: "新名單管理",
  customers: "服務客戶",
  renewals: "續約追蹤",
  to: "TO 降價申請",
  inbox: "收件夾",
  contracts: "合約設定",
};
const salesNav: View[] = ['leads', 'contacts', 'customers', 'renewals', 'to', 'inbox'];
const managerNav: { title: string; view: View }[] = [
  { title: '營運管理', view: 'overview' },
  { title: '名單管理', view: 'newLeads' },
  { title: '系統設定', view: 'contracts' },
];
const errors: Record<string, string> = {
  FORBIDDEN: "此帳號沒有操作權限。",
  STAFF_NOT_ASSIGNED_TO_BRANCH: "此帳號未指派到本館。",
  INVALID_INPUT: "請確認輸入內容。",
  INVALID_SIGNATURE: "請在簽名區留下完整的手寫簽名。",
  INVALID_EMAIL: "電子郵件格式不正確。",
  ALREADY_CONVERTED: "此名單已成交，請至服務客戶檢視。",
};
const viewIcons: Record<View, ReactNode> = {
  plans: <IconTicket />,
  sign: <IconContract />,
  overview: <IconHome />,
  leads: <IconGroup />,
  contacts: <IconClock />,
  newLeads: <IconGroup />,
  customers: <IconGroup />,
  renewals: <IconCalendarCheck />,
  to: <IconReceipt />,
  inbox: <IconContract />,
  contracts: <IconContract />,
};
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
}
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="sal-empty">
      <span className="sal-empty-icon">
        <IconContract size={28} />
      </span>
      <p>{children}</p>
    </div>
  );
}
function Badge({ status }: { status: string }) {
  return (
    <span className={`sal-badge sal-${status.toLowerCase()}`}>
      {statusName[status as keyof typeof statusName] ??
        requestName[status as keyof typeof requestName] ??
        status}
    </span>
  );
}
function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const listener = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
      if (e.key === "Tab") {
        const nodes = ref.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled):not([aria-hidden="true"]),textarea:not(:disabled),a[href],[tabindex="0"]',
        );
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === ref.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", listener);
    return () => {
      document.body.style.overflow = old;
      document.removeEventListener("keydown", listener);
      prev?.focus();
    };
  }, []);
  return (
    <div
      className="sal-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sal-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
        tabIndex={-1}
      >
        <header>
          <h2>{title}</h2>
          <button
            className="sal-icon-btn"
            aria-label="關閉視窗"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export default function SalesApp({
  apiUrl,
  tenantId,
  branchId,
  staffId,
  initialManager,
  internalPage,
  arrival,
  demo,
  embeddedView,
  onEmbeddedNavigate,
  registerLeaveGuard,
}: Props) {
  const embedded = embeddedView !== undefined;
  const sessions = useWorkspaceSessions(),
    sessionKey = `${apiUrl}:${tenantId}:${branchId}:${staffId}`,
    saved = sessions.get(sessionKey);
  const [data, setData] = useState<Workspace | null>(saved?.data ?? null),
    [view, setView] = useState<View>(
      embeddedView ?? (internalPage
        ? ((saved?.internalView as View) ??
            (initialManager ? "overview" : "leads"))
        : (saved?.publicView ?? "plans")),
    );
  const [motion, setMotion] = useState<"idle" | "dragging" | "leaving">("idle");
  const shell = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLElement>(null);
  const previousView = useRef(view);
  useLayoutEffect(() => {
    const from = previousView.current;
    previousView.current = view;
    if (internalPage || from === view || !["plans", "sign"].includes(from) || !["plans", "sign"].includes(view)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Immediate content change with a small settling motion: no blank interstitial,
    // no delayed navigation, and no keyed remount of the signing form.
    const animation = content.current?.animate?.([
      { opacity: 0.94, transform: "translateY(3px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: 280, easing: "cubic-bezier(.2,.65,.3,1)" });
    return () => animation?.cancel();
  }, [view, internalPage]);
  const [entering, setEntering] = useState(!!arrival);
  const dirty = useRef(false),
    main = useRef<HTMLDivElement>(null);
  useEffect(() => { if (embeddedView !== undefined) { setView(embeddedView); dirty.current = false; } }, [embeddedView]);
  const signatureKey = useRef(saved?.signatureKey ?? "");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  useEffect(() => {
    registerLeaveGuard?.(() => !busy && (!dirty.current || window.confirm('尚有未儲存的內容，確定切換頁面嗎？')));
    return () => registerLeaveGuard?.(null);
  }, [registerLeaveGuard, busy]);
  const contractApi = useMemo(() => createStaffApi({ apiUrl, tenantId, branchId, staffId }), [apiUrl, tenantId, branchId, staffId]);
  const contractFlash = useCallback((message: string, isError?: boolean) => {
    if (isError) setError(message); else setNotice(message);
  }, []);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("ALL"),
    [leadId, setLeadId] = useState(saved?.leadId ?? ""),
    [customerId, setCustomerId] = useState(saved?.customerId ?? ""),
    [planId, setPlanId] = useState(saved?.planId ?? "");
  const [contactDate, setContactDate] = useState<ContactDateFilter>('TODAY');
  const [contactStatus, setContactStatus] = useState<ContactStatusFilter>('ALL');
  const [contactClock, setContactClock] = useState(Date.now);
  useEffect(() => {
    if (view !== 'contacts') return;
    setContactClock(Date.now());
    const timer = setInterval(() => setContactClock(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [view]);
  const [newLead, setNewLead] = useState(false),
    [review, setReview] = useState<ToRequest | null>(null),
    [agreement, setAgreement] = useState<Agreement | null>(null);
  const [signature, setSignature] = useState<Strokes>(saved?.signature ?? []),
    [consent, setConsent] = useState(saved?.consent ?? false),
    [signer, setSigner] = useState(saved?.signer ?? ""),
    [offerId, setOfferId] = useState(saved?.offerId ?? "");
  const [createdAgreement, setCreatedAgreement] = useState(
    saved?.createdAgreement ?? "",
  );
  const [contractPreview, setContractPreview] = useState<ContractPreview | null>(saved?.contractPreview ?? null);
  const internal = internalPage;
  const destination = workspaceDestination(initialManager, internal, { tenant: tenantId, branch: branchId, staff: staffId });
  useEffect(() => {
    setEntering(!!arrival);
    const t = setTimeout(() => setEntering(false), 360);
    return () => clearTimeout(t);
  }, [arrival, internalPage]);
  // Next may retain this component between sibling pages: update the area, never reveal it by tab state.
  useEffect(() => {
    if (embedded) return;
    setView(
      internalPage
        ? ((sessions.get(sessionKey)?.internalView as View) ??
            (initialManager ? "overview" : "leads"))
        : (sessions.get(sessionKey)?.publicView ?? "plans"),
    );
    setMotion("idle");
    shell.current?.style.setProperty("--swipe-x", "0px");
  }, [internalPage, initialManager, sessionKey, sessions, embedded]);
  const base = `${apiUrl}/sales/branches/${branchId}`;
  const headers = {
    "Content-Type": "application/json",
    "X-Tenant-Id": tenantId,
    "X-Staff-Id": staffId,
  };
  const call = useCallback(
    async (path = "", method = "GET", body?: unknown) => {
      const r = await fetch(`${apiUrl}/sales/branches/${branchId}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Tenant-Id": tenantId,
          "X-Staff-Id": staffId,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok)
        throw new Error(
          errors[j.code] ??
            (typeof j.message === "string"
              ? j.message
              : "連線失敗，請稍後重試。"),
        );
      return j;
    },
    [apiUrl, branchId, tenantId, staffId],
  );
  const refresh = useCallback(async () => {
    try {
      const result = (await call()) as Workspace;
      setData(result); setRefreshFailed(false);
      return result;
    } catch (e) { setRefreshFailed(true); throw e; }
  }, [call]);
  useEffect(() => {
    let live = true;
    const run = () =>
      refresh().catch((e) => {
        if (live) setError(e.message);
      });
    void run();
    const timer = setInterval(() => {
      if (!document.hidden) void run();
    }, 20000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [refresh]);
  async function act(task: () => Promise<unknown>, message = "已儲存。") {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
      dirty.current = false;
      setNotice(message);
      try {
        await refresh();
      } catch {
        setError("操作已完成，但最新資料載入失敗，請重新整理。");
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗，請重試。");
      return false;
    } finally {
      setBusy(false);
    }
  }
  function navigate(v: View) {
    if (v !== view && dirty.current) {
      if (!window.confirm('尚有未儲存的內容，確定切換頁面嗎？')) return;
      dirty.current = false;
    }
    if (internalPage && ["plans", "sign"].includes(v)) {
      sessions.set(sessionKey, {
        ...sessions.get(sessionKey),
        publicView: v as "plans" | "sign",
      });
      setNotice("已準備簽約方案。連點兩下 A 標誌後，左右滑動頁首皆可繼續。");
      return;
    }
    if (!internalPage && !["plans", "sign"].includes(v)) return;
    setView(v);
    onEmbeddedNavigate?.(v);
    setQuery("");
    setFilter("ALL");
    setNotice("");
    setError("");
  }
  function selectLead(id: string) {
    if (id === leadId) return;
    if (dirty.current && !window.confirm('尚有未儲存的內容，確定切換名單嗎？')) return;
    dirty.current = false;
    setLeadId(id);
  }
  const leads = data?.leads ?? [],
    prospects = leads.filter((l) => l.status !== "CONVERTED" && !isPendingIntake(l)),
    selectedLead = leads.find((l) => l.id === leadId);
  const selectedPlan = data?.plans.find((p) => p.id === planId);
  const selectedCustomer = data?.customers.find((c) => c.id === customerId);
  const eligible =
    data?.requests.filter(
      (r) =>
        r.leadId === leadId &&
        r.planId === planId &&
        r.requesterId === staffId &&
        r.status === "APPROVED" &&
        Number(r.listPrice) === Number(selectedPlan?.monthlyPrice),
    ) ?? [];
  const offer = eligible.find((r) => r.id === offerId),
    price = offer?.offerPrice ?? selectedPlan?.monthlyPrice ?? null;
  useEffect(() => {
    const nextKey = JSON.stringify([
      leadId,
      planId,
      offerId,
      selectedPlan?.terms?.id,
      price,
      selectedPlan?.contractMonths,
      selectedPlan?.name,
      selectedLead?.name,
      selectedLead?.phone,
    ]);
    if (signatureKey.current === nextKey) return;
    signatureKey.current = nextKey;
    setSignature([]);
    setConsent(false);
    setSigner("");
    setContractPreview(null);
  }, [leadId, planId, offerId, selectedPlan?.terms?.id, price, selectedPlan?.contractMonths, selectedPlan?.name, selectedLead?.name, selectedLead?.phone]);
  useEffect(() => {
    sessions.set(sessionKey, {
      ...sessions.get(sessionKey),
      data: data ?? undefined,
      leadId,
      planId,
      offerId,
      customerId,
      signature,
      consent,
      signer,
      signatureKey: signatureKey.current,
      createdAgreement,
      contractPreview,
      ...(internalPage
        ? { internalView: view }
        : { publicView: view as "plans" | "sign" }),
    });
  }, [
    sessions,
    sessionKey,
    data,
    leadId,
    planId,
    offerId,
    customerId,
    signature,
    consent,
    signer,
    createdAgreement,
    contractPreview,
    view,
    internalPage,
  ]);
  const unread = data?.manager
    ? data.requests.filter((r) => r.status === "PENDING").length
    : data?.requests.filter((r) => r.status !== "PENDING" && !r.readAt).length;
  const match = (x: { name: string; phone: string }) =>
    `${x.name} ${x.phone}`.toLowerCase().includes(query.toLowerCase().trim());
  const visibleProspects = prospects.filter(match).filter(l => view === 'contacts'
    ? matchesContactFilters(l, contactDate, contactStatus, contactClock)
    : filter === 'ALL' || l.status === filter);
  function begin(plan: Plan) {
    setContractPreview(null);
    setSignature([]);
    setConsent(false);
    setPlanId(plan.id);
    setOfferId("");
    setCreatedAgreement("");
    navigate("sign");
  }
  async function download(id: string, name: string) {
    await act(async () => {
      const r = await fetch(`${base}/attachments/${id}`, { headers });
      if (!r.ok) throw new Error("無法下載附件。");
      const url = URL.createObjectURL(await r.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }, "附件已下載。");
  }
  async function openAgreement(id: string) {
    await act(async () => setAgreement(await call(`/agreements/${id}`)), "");
  }
  async function contactLead(id: string) {
    await act(() => call(`/leads/${id}/contacts`, 'POST'), '聯絡日期與時間已記錄。');
  }
  async function upload(file: File | undefined, kind: string, id: string) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError("請選擇 2 MB 以內的 PDF、PNG 或 JPEG。");
      return;
    }
    await act(async () => {
      const value = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.onerror = () => reject(new Error("無法讀取檔案。"));
        r.readAsDataURL(file);
      });
      await call(`/leads/${id}/attachments`, "POST", {
        kind,
        name: file.name,
        base64: value,
      });
    }, "附件已保存，成交後仍可在客戶紀錄中下載。");
  }

  return (
    <div
      ref={main}
      role={embedded ? undefined : 'main'}
      onChangeCapture={(e) => {
        if ((e.target as HTMLElement).closest("form")) dirty.current = true;
      }}
      className={`sal-app sal-member-style ${embedded ? 'sal-embedded' : ''} ${internal ? "sal-internal" : "sal-customer-facing"} ${motion !== "idle" || entering ? "sal-in-transit" : ""}`}
    >
      <div className="sal-transition-backdrop" aria-hidden="true">
        <div className="sal-transition-brand">
          <span className="brand-mark sal-transition-logo" />
          <span className="sal-transition-wordmark">雅典健身</span>
          <span className="sal-transition-caption">ATHENS FITNESS</span>
        </div>
      </div>
      <div
        ref={shell}
        className={`sal-shell sal-swipe-shell ${!embedded && internal && data?.manager ? 'sal-manager-workspace' : ''} ${motion === "dragging" ? "is-dragging" : ""} ${motion === "leaving" ? "is-leaving" : ""} ${entering ? `sal-enter-${arrival}` : ""}`}
      >
        {!embedded && <SwipeHeader
          destination={destination}
          disabled={busy || newLead || !!review || !!agreement}
          onMotion={(offset, phase) => {
            setEntering(false);
            // Only composite the shell while dragging; do not rerender the CRM every frame.
            shell.current?.style.setProperty("--swipe-x", `${offset}px`);
            setMotion(phase);
          }}
          beforeSwitch={() =>
            !dirty.current ||
            window.confirm(
              "表單中有尚未儲存的修改，確定離開？簽約方案與手寫筆跡會保留。",
            )
          }
        >
          {internal && (
            <>
              <div className="sal-header-context">
                <span>
                  {data?.manager ? "MANAGER WORKSPACE" : "SALES WORKSPACE"}
                </span>
                <strong>{data?.manager ? "主管工作台" : "銷售內部作業"}</strong>
              </div>
              {data?.manager && data.metrics && <div className="sal-manager-live staff-header-stats" aria-label="館內即時摘要">
                <span className="staff-stat"><span className="serif">{data.metrics.inside}</span>館內人數</span>
                <span className="staff-stat"><span className="serif">{data.metrics.pending}</span>待審 TO</span>
              </div>}
              <div className="sal-top-actions">
                <div className="sal-staff-identity">
                  <span>{data?.me.name.replace("（示範）", "")}</span>
                  <small>{demo ? "本機示範帳號" : data?.branch.name}</small>
                </div>
              </div>
            </>
          )}
        </SwipeHeader>}
        {!embedded && internal && data?.manager && <aside className="staff-sidebar sal-manager-sidebar" aria-label="主管專屬功能">
          <div className="staff-sidebar-head">主管工作台</div>
          <nav className="staff-tabs" aria-label="主管管理功能">
            {managerNav.map(item => <div className="staff-nav-group" key={item.view}>
              <span className="staff-nav-title">{item.title}</span>
              <button type="button" className={`staff-tab ${view === item.view ? 'on' : ''}`} aria-current={view === item.view ? 'page' : undefined} onClick={() => navigate(item.view)}>
                {viewIcons[item.view]}<span>{navLabels[item.view]}</span>
              </button>
            </div>)}
          </nav>
        </aside>}
        {!internal && (
          <nav className="sal-public-tabs ath-pill-nav" aria-label="會員方案與合約">
            <div className="ath-pill-rail">
            <button
              type="button"
              className={`ath-pill ${view === "plans" ? "active" : ""}`}
              aria-current={view === "plans" ? "page" : undefined}
              onClick={() => navigate("plans")}
            >
              <PillNavContent icon={<IconTicket size={20} />} label="方案介紹" />
            </button>
            <button
              type="button"
              className={`ath-pill ${view === "sign" ? "active" : ""}`}
              aria-current={view === "sign" ? "page" : undefined}
              onClick={() => navigate("sign")}
            >
              <PillNavContent icon={<IconContract size={20} />} label="合約簽署" />
            </button>
            </div>
            <p>
              <IconClock size={16} /> 依你的節奏，開始訓練
            </p>
          </nav>
        )}
        {internal && (
          <nav className="sal-internal-tabs ath-pill-nav" aria-label="內部工作區">
            <div className="ath-pill-rail">
            {salesNav.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`ath-pill ${view === v ? "active" : ""}`}
                  aria-current={view === v ? "page" : undefined}
                  onClick={() => navigate(v)}
                >
                  <PillNavContent icon={viewIcons[v]} label={navLabels[v]} badge={v === "inbox" ? unread : undefined} />
                </button>
              ))}
            </div>
          </nav>
        )}
        <section ref={content} className="sal-content">
          <div className="sal-heading">
            <span className="brand-mark sal-content-watermark" aria-hidden="true" />
            <div>
              <p className="sal-eyebrow">
                {internal ? "TEAM WORKSPACE" : "ATHENS MEMBERSHIP"} /{" "}
                {navLabels[view]}
              </p>
              <h1>{titles[view]}</h1>
            </div>
            {internal && data && (
              <button
                className="sal-refresh"
                disabled={busy}
                onClick={() => void act(async () => {}, "資料已更新。")}
              >
                ↻ 更新 <small>{time(data.refreshedAt)}</small>
              </button>
            )}
          </div>
          {error && (
            <div className="sal-alert error" role="alert">
              {error}
              <button onClick={() => setError("")} aria-label="關閉錯誤提示">
                ×
              </button>
            </div>
          )}
          {notice && (
            <div className="sal-alert" role="status">
              {notice}
              <button onClick={() => setNotice("")} aria-label="關閉提示">
                ×
              </button>
            </div>
          )}
          {!data ? (
            <Empty>
              {error
                ? internal
                  ? "暫時無法取得工作區。請確認 API 已啟動、帳號已指派。"
                  : "暫時無法載入資料，請稍後再試。"
                : "正在載入…"}
            </Empty>
          ) : (
            <>
              {view === "plans" && (
                <>
                  <div className="sal-member-intro">
                    <div className="sal-intro-message">
                      <span className="sal-intro-medallion">
                        <span className="brand-mark" />
                      </span>
                      <div>
                        <p>STRENGTH · BALANCE · YOU</p>
                        <h2>把更好的自己，練成日常。</h2>
                        <span>比較課程權益與月費，選擇屬於你的訓練方式。</span>
                      </div>
                    </div>
                    <div className="sal-journey" aria-label="入會流程">
                      <span className="current">
                        <i>1</i>選擇方案
                      </span>
                      <b aria-hidden="true" />
                      <span>
                        <i>2</i>確認條款
                      </span>
                      <b aria-hidden="true" />
                      <span>
                        <i>3</i>親筆簽署
                      </span>
                    </div>
                  </div>
                  <div className="sal-section-title">
                    <h2>會員方案</h2>
                    <span>月費以新臺幣計價 · 簽署前可完整閱讀條款</span>
                  </div>
                  <div className="sal-plan-grid">
                    {data.plans.map((p, i) => (
                      <article
                        key={p.id}
                        className={`sal-plan sal-plan-tone-${i % 3}`}
                      >
                        <span className="sal-plan-geometry" aria-hidden="true">
                          <i className="sal-geo-ring" />
                          <i className="sal-geo-line" />
                          <i className="sal-geo-dot" />
                        </span>
                        <div className="sal-label-row">
                          <span className="sal-plan-symbol">
                            <IconTicket size={24} />
                          </span>
                          <span>
                            {p.contractMonths
                              ? `${p.contractMonths} 個月`
                              : "無固定合約期"}
                          </span>
                        </div>
                        <h3>{p.name}</h3>
                        <div className="sal-price">
                          {money(p.monthlyPrice)}
                          <small>{p.monthlyPrice !== null ? "/ 月" : ""}</small>
                        </div>
                        <ul>
                          {p.entitlements.map((e) => (
                            <li key={e.id}>
                              <span>✓</span>
                              {e.category.name}
                              <b>
                                {e.perMonth === null
                                  ? "不限次"
                                  : `${e.perMonth} 堂 / 月`}
                              </b>
                            </li>
                          ))}
                          {!p.entitlements.length && (
                            <li>服務內容依發布的合約條款</li>
                          )}
                        </ul>
                        <button
                          className="sal-primary"
                          disabled={p.monthlyPrice === null}
                          onClick={() => begin(p)}
                        >
                          了解方案與簽約 <span>↗</span>
                        </button>
                        {!p.terms && (
                          <small className="sal-plan-warning">
                            尚未發布簽約條款，暫不開放簽署
                          </small>
                        )}
                      </article>
                    ))}
                  </div>
                  {!data.plans.length && (
                    <Empty>尚無已啟用方案，請由管理員至方案設定新增。</Empty>
                  )}
                </>
              )}
              {view === "sign" &&
                (createdAgreement ? (
                  <div className="sal-success">
                    <span>✓</span>
                    <p className="sal-eyebrow">A NEW CHAPTER</p>
                    <h2>簽約完成，歡迎加入雅典。</h2>
                    <p>
                      名單已轉為服務客戶，簽名與本次合約已同步至會員個人檔案的「我的合約」。
                      <br />
                      此步驟不收款；請至櫃台完成付款與會籍開通確認。
                    </p>
                    <div>
                      <button
                        className="sal-primary"
                        onClick={() => void openAgreement(createdAgreement)}
                      >
                        檢視簽署副本
                      </button>
                      <button
                        onClick={() => {
                          setCreatedAgreement("");
                          setLeadId("");
                          navigate("plans");
                        }}
                      >
                        返回方案介紹
                      </button>
                    </div>
                  </div>
                ) : (
                  !contractPreview ? <div className="sal-sign-confirm">
                    <section className="sal-panel" data-form-flow="plan">
                      <p className="sal-eyebrow">01 / CONFIRM YOUR PLAN</p>
                      <h2>確認方案與簽署人</h2>
                      <p className="sal-note">先確認會籍週期與成交月費，再生成本次專屬合約。</p>
                      <label>
                        簽署名單
                        <SearchSelect
                          disabled={busy}
                          value={leadId}
                          onChange={(e) => {
                            setLeadId(e.target.value);
                            setOfferId("");
                          }}
                        >
                          <option value="">請選擇名單</option>
                          {prospects
                            .filter((l) => l.ownerId === staffId)
                            .map((l) => (
                              <option value={l.id} key={l.id}>
                                {l.name} · {l.phone}
                              </option>
                            ))}
                        </SearchSelect>
                      </label>
                      <button
                        className="sal-text-button"
                        disabled={busy}
                        onClick={() => setNewLead(true)}
                      >
                        ＋ 建立新名單
                      </button>
                      <label>
                        會員方案
                        <SearchSelect
                          disabled={busy}
                          value={planId}
                          onChange={(e) => {
                            setPlanId(e.target.value);
                            setOfferId("");
                          }}
                        >
                          <option value="">請選擇方案</option>
                          {data.plans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} · {money(p.monthlyPrice)} / 月
                            </option>
                          ))}
                        </SearchSelect>
                      </label>
                      {eligible.length > 0 && (
                        <label>
                          已核准的優惠
                          <SearchSelect
                            disabled={busy}
                            value={offer?.id ?? ""}
                            onChange={(e) => setOfferId(e.target.value)}
                          >
                            <option value="">使用標準方案</option>
                            {eligible.map((r) => (
                              <option key={r.id} value={r.id}>
                                {money(r.offerPrice)} / 月 · 已核准 TO
                              </option>
                            ))}
                          </SearchSelect>
                        </label>
                      )}
                      <div className="sal-quote">
                        <span>{offer ? "主管核准月費" : "標準月費"}</span>
                        <strong>
                          {money(price)}
                          <small>/ 月</small>
                        </strong>
                        {offer && (
                          <del>
                            原價 {money(selectedPlan?.monthlyPrice ?? null)}
                          </del>
                        )}
                        <p>
                          {selectedPlan?.contractMonths
                            ? `合約期間 ${selectedPlan.contractMonths} 個月`
                            : "合約期間依方案條款"}{" "}
                          · 簽約日生效
                        </p>
                      </div>
                      <p className="sal-note">
                        優惠方案僅在主管核准後開放，並限本次名單及指定方案使用。簽約不等同收款。
                      </p>
                      <button className="sal-primary sal-full" data-form-flow-submit disabled={busy || !selectedLead || selectedLead.status === 'CONVERTED' || !selectedPlan?.terms || price === null}
                        onClick={() => void act(async () => {
                          const preview = await call('/agreements/preview', 'POST', { leadId, planId, versionId: selectedPlan?.terms?.id, toRequestId: offer?.id, expectedPrice: Number(price) });
                          setSignature([]); setConsent(false); setSigner(''); setContractPreview(preview);
                        }, '')}>
                        {busy ? '正在生成…' : '確認方案與價格・生成合約 →'}
                      </button>
                      {selectedPlan && !selectedPlan.terms && <p className="sal-note">此方案尚未發布合約，請由主管設定後再簽約。</p>}
                    </section>
                  </div> : <article className="sal-contract-paper" aria-label="合約閱讀與簽署">
                    <header className="sal-contract-heading">
                      <div className="sal-label-row"><p className="sal-eyebrow">02 / YOUR CONTRACT</p>
                        <button className="sal-text-button" disabled={busy} onClick={() => {
                          if (signature.length && !window.confirm('返回修改方案會清除本次簽名，確定繼續嗎？')) return;
                          setContractPreview(null); setSignature([]); setConsent(false); setSigner('');
                        }}>← 修改方案</button>
                      </div>
                      <p className="sal-note">條款第 {contractPreview.version} 版 · 已帶入會員、週期與成交金額</p>
                      <div className="sal-contract-summary"><strong>{contractPreview.fields['會員姓名']}</strong><span>{contractPreview.fields['方案名稱']}</span><span>{contractPreview.fields['合約週期']} · {contractPreview.fields['合約金額']}</span></div>
                    </header>
                    <ContractDocument title={contractPreview.title} body={contractPreview.body} />
                    <footer className="sal-sign-panel sal-contract-signoff">
                      <h3>簽署確認</h3>
                      <label className="sal-check">
                        <input
                          type="checkbox"
                          checked={consent}
                          disabled={!selectedPlan?.terms || busy}
                          onChange={(e) => setConsent(e.target.checked)}
                        />
                        <span>
                          我已閱讀並同意上述合約及本次方案價格，確認本人簽署。
                        </span>
                      </label>
                      <label>
                        簽署人姓名
                        <input
                          value={signer}
                          onChange={(e) => setSigner(e.target.value)}
                          placeholder="請輸入與名單相同的姓名"
                          maxLength={80}
                          disabled={busy}
                        />
                      </label>
                      <Signature
                        value={signature}
                        onChange={setSignature}
                        disabled={busy}
                      />
                      <button
                        className="sal-primary sal-full"
                        disabled={
                          busy ||
                          !consent ||
                          !signature.length ||
                          !selectedLead ||
                          selectedLead.status === "CONVERTED" ||
                          !selectedPlan?.terms ||
                          price === null ||
                          signer !== selectedLead.name
                        }
                        onClick={() =>
                          void act(async () => {
                            const r = await call("/agreements", "POST", {
                              leadId,
                              planId,
                              versionId: selectedPlan?.terms?.id,
                              consent,
                              signature,
                              signerName: signer,
                              toRequestId: offer?.id,
                              expectedPrice: Number(price),
                              documentDigest: contractPreview.digest,
                            });
                            setCreatedAgreement(r.id);
                            setSignature([]);
                            setConsent(false);
                            setContractPreview(null);
                          }, "合約已保存。")
                        }
                      >
                        {busy ? "正在保存…" : "完成簽署並同步會員檔案 →"}
                      </button>
                      <small className="sal-note">
                        保存手寫簽署紀錄；不提供電子憑證或身分核驗服務。
                      </small>
                    </footer>
                  </article>
                ))}
              {view === 'contracts' && data.manager && <StaffContracts api={contractApi} tz="Asia/Taipei" flash={contractFlash} />}
              {view === "overview" &&
                (data.manager && data.metrics ? (
                  <>
                    <div className="sal-manager-welcome">
                      <div>
                        <span className="sal-live-dot" />
                        館內動態
                        <span className="sal-manager-branch">
                          {data.branch.name.replace(/信義館/g, "").trim()}
                        </span>
                      </div>
                      <span>每 20 秒更新 · {time(data.refreshedAt)}</span>
                    </div>
                    <div className="sal-metrics">
                      {[
                        {
                          label: "目前在館",
                          value: data.metrics.inside,
                          unit: "人",
                          note: "未離館 · 最近 4 小時",
                          icon: <IconGroup size={22} />,
                          main: true,
                        },
                        {
                          label: "今日入館",
                          value: data.metrics.visits,
                          unit: "人次",
                          note: "依入館登記紀錄",
                          icon: <IconCalendarCheck size={22} />,
                        },
                        {
                          label: "本月實收",
                          value: money(data.metrics.revenue),
                          unit: "",
                          note: "依 POS 收款，不含僅簽約",
                          icon: <IconReceipt size={22} />,
                        },
                        {
                          label: "待審 TO",
                          value: data.metrics.pending,
                          unit: "件",
                          note: "等待主管回覆",
                          action: "inbox" as View,
                          icon: <IconContract size={22} />,
                        },
                      ].map((m) => (
                        <article
                          key={m.label}
                          className={m.main ? "accent" : ""}
                        >
                          <div className="sal-metric-heading">
                            <span>{m.label}</span>
                            <span className="sal-metric-gem">{m.icon}</span>
                          </div>
                          <strong>
                            {m.value}
                            <small>{m.unit}</small>
                          </strong>
                          <p>{m.note}</p>
                          {m.action && (
                            <button onClick={() => navigate(m.action!)}>
                              前往審核 ↗
                            </button>
                          )}
                        </article>
                      ))}
                    </div>
                    <div className="sal-manager-shortcuts">
                      <button onClick={() => navigate("inbox")}>
                        <span className="sal-shortcut-icon">
                          <IconContract size={26} />
                        </span>
                        <span>
                          <b>處理 TO 申請</b>
                          <small>
                            {data.metrics.pending
                              ? `${data.metrics.pending} 件等待你的回覆`
                              : "目前沒有待審核申請"}
                          </small>
                        </span>
                        <IconArrow />
                      </button>
                      <button onClick={() => navigate("renewals")}>
                        <span className="sal-shortcut-icon">
                          <IconCalendarCheck size={26} />
                        </span>
                        <span>
                          <b>續約追蹤</b>
                          <small>
                            {data.metrics.renewals} 份合約將於一個月內到期
                          </small>
                        </span>
                        <IconArrow />
                      </button>
                      <button onClick={() => navigate("leads")}>
                        <span className="sal-shortcut-icon">
                          <IconGroup size={26} />
                        </span>
                        <span>
                          <b>檢視團隊名單</b>
                          <small>{prospects.length} 位未成交名單</small>
                        </span>
                        <IconArrow />
                      </button>
                    </div>
                    <OperationsCharts data={data} onNavigate={navigate} />
                    <div className="sal-overview-grid">
                      <section className="sal-panel">
                        <div className="sal-section-title">
                          <h2>團隊工作摘要</h2>
                          <span>真實紀錄，即時更新</span>
                        </div>
                        <div className="sal-stat-list">
                          <div>
                            <span>今日已排課程</span>
                            <b>{data.metrics.sessions} 堂</b>
                          </div>
                          <div>
                            <span>今日名單入館紀錄</span>
                            <b>{data.metrics.appointments} 筆</b>
                          </div>
                          <div>
                            <span>本月新簽合約</span>
                            <b>{data.metrics.signed} 份</b>
                          </div>
                          <div>
                            <span>一個月內合約到期</span>
                            <button onClick={() => navigate("renewals")}>
                              {data.metrics.renewals} 份 →
                            </button>
                          </div>
                        </div>
                      </section>
                      <section className="sal-panel">
                        <div className="sal-section-title">
                          <h2>待處理申請</h2>
                          <button onClick={() => navigate("inbox")}>
                            查看全部 →
                          </button>
                        </div>
                        {data.requests
                          .filter((r) => r.status === "PENDING")
                          .slice(0, 3)
                          .map((r) => (
                            <button
                              className="sal-request-preview"
                              key={r.id}
                              onClick={() => setReview(r)}
                            >
                              <div>
                                <b>{r.lead.name}</b>
                                <span>{r.planName}</span>
                              </div>
                              <div>
                                <strong>{money(r.offerPrice)}</strong>
                                <small>申請月費 →</small>
                              </div>
                            </button>
                          ))}
                        {!data.metrics.pending && (
                          <Empty>目前沒有待審核的 TO 申請。</Empty>
                        )}
                      </section>
                    </div>
                  </>
                ) : (
                  <Empty>此帳號沒有主管權限，請使用銷售工作區。</Empty>
                ))}
              {view === 'newLeads' && data.manager && <NewLeads leads={leads} selectedId={leadId} onSelect={selectLead} busy={busy} onCreate={() => setNewLead(true)}
                onContact={id => void contactLead(id)}
                onSave={(id, x) => act(() => call(`/leads/${id}`, 'PATCH', x), '新名單資訊已更新。')} />}
              {(view === "leads" || view === 'contacts') && (
                <div className={view === 'leads' ? 'sal-leads-overview' : undefined}>
                  <div className="sal-leads-main">
                  {view === 'leads' && <p className="sal-note">檢視與編輯名單基本資料、來源、需求及附件。聯絡操作與每次對話內容請至「名單聯絡」。</p>}
                  {view === 'contacts' && <p className="sal-note">僅列出未預約與追蹤中名單。依台北日期及最近一次聯絡紀錄計算；從未聯絡者納入各日期選項。共 {visibleProspects.length} 筆。</p>}
                  <div className="sal-toolbar">
                    <label className="sal-search ath-field-shell">
                      <span>
                        <IconSearch size={20} />
                      </span>
                      <input
                        aria-label="搜尋名單"
                        placeholder="搜尋名單姓名、電話"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    {view === 'contacts' ? <>
                      <label className="sal-contact-filter">日期
                        <SearchSelect aria-label="聯絡日期篩選" value={contactDate} onChange={e => setContactDate(e.target.value as ContactDateFilter)}>
                          {(['ALL', 'TODAY', '7', '21'] as const).map(value => <option key={value} value={value}>{contactDateLabels[value]}</option>)}
                        </SearchSelect>
                      </label>
                      <label className="sal-contact-filter">名單狀態
                        <SearchSelect aria-label="名單狀態篩選" value={contactStatus} onChange={e => setContactStatus(e.target.value as ContactStatusFilter)}>
                          <option value="ALL">全部（未預約、追蹤中）</option><option value="UNBOOKED">未預約</option><option value="FOLLOWING">追蹤中</option>
                        </SearchSelect>
                      </label>
                    </> : <SearchSelect
                      aria-label="名單狀態"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option value="ALL">所有未成交名單</option>
                      {Object.entries(statusName)
                        .filter(([s]) => s !== "CONVERTED")
                        .map(([s, n]) => (
                          <option key={s} value={s}>
                            {n}
                          </option>
                        ))}
                    </SearchSelect>}
                    {view === 'leads' && <button
                      className="sal-primary"
                      onClick={() => setNewLead(true)}
                    >
                      ＋ 新增入館名單
                    </button>}
                  </div>
                  <div className={`sal-crm-grid ${view === 'contacts' ? 'sal-contact-layout' : 'sal-information-layout'}`}>
                    <div className="sal-record-list">
                      {visibleProspects
                        .map((l) => (
                          <button
                            key={l.id}
                            className={leadId === l.id ? "selected" : ""}
                            onClick={() => selectLead(l.id)}
                          >
                            <div>
                              <b>{l.name}</b>
                              <Badge status={l.status} />
                            </div>
                            <p className="sal-phone">{l.phone}</p>
                            <SourceBadge source={l.source} />
                            {view === 'contacts' && <small>{lastContactAt(l) ? `最近聯絡 ${contactTime(lastContactAt(l)!)}` : '尚無聯絡紀錄'}</small>}
                            {view === 'leads' && l.email && <small>{l.email}</small>}
                            <small>
                              {view === 'contacts' && l.followUpAt
                                ? `下次追蹤 ${time(l.followUpAt)}`
                                : `建立於 ${day(l.createdAt)}`}{" "}
                              · {view === 'contacts' ? `${l.contacts?.length ?? 0} 次聯絡` : `${l.attachments.length} 份附件`}
                            </small>
                          </button>
                        ))}
                      {!visibleProspects.length && (
                        <Empty>
                          沒有符合條件的名單。
                          <br />
                          {view === 'contacts' ? '可調整日期或名單狀態篩選。' : '新增名單後即可記錄參觀、追蹤與附件。'}
                        </Empty>
                      )}
                    </div>
                    {selectedLead && selectedLead.status !== "CONVERTED" && !isPendingIntake(selectedLead) && (view !== 'contacts' || visibleProspects.some(l => l.id === leadId)) ? (
                      view === 'contacts' ? <ContactWorkspace key={selectedLead.id} lead={selectedLead} busy={busy}
                        onInformation={() => navigate('leads')}
                        record={x => act(() => call(`/leads/${selectedLead.id}/contacts`, 'POST', x), '本次聯絡內容、結果與時間已保存。')} /> : <LeadDetail
                        key={selectedLead.id}
                        lead={selectedLead}
                        busy={busy}
                        save={(x) =>
                          void act(() => call(`/leads/${leadId}`, "PATCH", x))
                        }
                        visit={(x) =>
                          act(
                            () => call(`/leads/${leadId}/visits`, "POST", x),
                            "入館紀錄已新增。",
                          )
                        }
                        upload={(f, k) => void upload(f, k, leadId)}
                        download={(id, n) => void download(id, n)}
                        onSign={() => {
                          setCreatedAgreement("");
                          navigate("sign");
                        }}
                        onTo={() => navigate("to")}
                        own={selectedLead.ownerId === staffId}
                      />
                    ) : (
                      <section className="sal-panel">
                        <Empty>{view === 'contacts' ? '選擇左側名單，記錄本次聯絡與安排下次追蹤。' : '選擇上方名單，檢視或編輯客戶資料。'}</Empty>
                      </section>
                    )}
                  </div>
                  </div>
                  {view === 'leads' && <LeadInsights leads={leads} refreshedAt={data.refreshedAt} manager={data.manager} stale={refreshFailed} onContacts={mode => {
                    navigate('contacts');
                    setContactDate(mode === 'stale' ? '21' : 'ALL');
                    setContactStatus(mode === 'following' ? 'FOLLOWING' : 'ALL');
                  }} />}
                </div>
              )}
              {view === "customers" && (
                <>
                  <div className="sal-toolbar">
                    <label className="sal-search ath-field-shell">
                      <span>
                        <IconSearch size={20} />
                      </span>
                      <input
                        aria-label="搜尋服務客戶"
                        placeholder="搜尋已成交客戶姓名、電話"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <span>
                      {data.customers.length} 位服務客戶 · 僅顯示已成交紀錄
                    </span>
                  </div>
                  <div className="sal-crm-grid">
                    <div className="sal-record-list">
                      {data.customers.filter(match).map((c) => (
                        <button
                          key={c.id}
                          className={customerId === c.id ? "selected" : ""}
                          onClick={() => setCustomerId(c.id)}
                        >
                          <div>
                            <b>{c.name}</b>
                            <Badge status="CONVERTED" />
                          </div>
                          <p className="sal-phone">{c.phone}</p>
                          <small>{c.memberships.length} 份會籍紀錄</small>
                        </button>
                      ))}
                      {!data.customers.filter(match).length && (
                        <Empty>目前沒有符合條件的已成交客戶。</Empty>
                      )}
                    </div>
                    {selectedCustomer ? (
                      <CustomerDetail
                        track={() =>
                          void act(
                            () =>
                              call(`/customers/${customerId}/tracking`, "POST"),
                            "已建立服務追蹤檔案。",
                          )
                        }
                        customer={selectedCustomer}
                        lead={leads.find((l) => l.memberId === customerId)}
                        busy={busy}
                        save={(x) =>
                          void act(() =>
                            call(
                              `/leads/${leads.find((l) => l.memberId === customerId)?.id}`,
                              "PATCH",
                              x,
                            ),
                          )
                        }
                        openAgreement={(id) => void openAgreement(id)}
                        download={(id, n) => void download(id, n)}
                        upload={(f, k) => {
                          const l = leads.find(
                            (l) => l.memberId === customerId,
                          );
                          if (l) void upload(f, k, l.id);
                        }}
                      />
                    ) : (
                      <section className="sal-panel">
                        <Empty>選擇客戶，檢視會籍、簽約與服務紀錄。</Empty>
                      </section>
                    )}
                  </div>
                </>
              )}
              {view === "renewals" && (
                <>
                  <div className="sal-toolbar">
                    <label className="sal-search ath-field-shell">
                      <span>
                        <IconSearch size={20} />
                      </span>
                      <input
                        aria-label="搜尋續約客戶"
                        placeholder="搜尋姓名、電話"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <span>今日起一個月內到期 · 包含暫停會籍</span>
                  </div>
                  <div className="sal-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>服務客戶</th>
                          <th>聯絡電話</th>
                          <th>即將到期方案</th>
                          <th>合約到期日</th>
                          <th>下次追蹤</th>
                          <th>服務紀錄</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.renewals.filter(match).map((r, i) => (
                          <tr key={`${r.memberId}-${i}`}>
                            <td>
                              <b>{r.name}</b>
                            </td>
                            <td className="sal-phone">{r.phone}</td>
                            <td>{r.planName}</td>
                            <td>
                              <span className="sal-due">{day(r.endAt)}</span>
                            </td>
                            <td>
                              {day(
                                leads.find((l) => l.memberId === r.memberId)
                                  ?.followUpAt ?? null,
                              )}
                            </td>
                            <td>
                              <button
                                onClick={() => {
                                  setCustomerId(r.memberId);
                                  navigate("customers");
                                }}
                              >
                                檢視／記錄追蹤 →
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!data.renewals.filter(match).length && (
                      <Empty>目前沒有一個月內到期的合約。</Empty>
                    )}
                  </div>
                </>
              )}
              {view === "to" && (
                <div className="sal-to-layout">
                  <section className="sal-panel">
                    <p className="sal-eyebrow">INTERNAL ONLY / TO REQUEST</p>
                    <h2>提出降價申請</h2>
                    <p className="sal-note">
                      優惠不會立即生效。主管核准後，指定名單的簽約頁才會出現優惠選項。
                    </p>
                    <form
                      onSubmit={(e) => {
                        const x = form(e);
                        void act(
                          () =>
                            call("/requests", "POST", {
                              ...x,
                              offerPrice: Number(x.offerPrice),
                            }),
                          "TO 申請已送至主管收件夾。",
                        );
                      }}
                    >
                      <label>
                        服務名單
                        <SearchSelect
                          name="leadId"
                          required
                          value={leadId}
                          onChange={(e) => setLeadId(e.target.value)}
                        >
                          <option value="">選擇未成交名單</option>
                          {prospects
                            .filter((l) => l.ownerId === staffId)
                            .map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name} · {l.phone}
                              </option>
                            ))}
                        </SearchSelect>
                      </label>
                      <label>
                        申請方案
                        <SearchSelect
                          name="planId"
                          required
                          value={planId}
                          onChange={(e) => setPlanId(e.target.value)}
                        >
                          <option value="">選擇方案</option>
                          {data.plans
                            .filter((p) => Number(p.monthlyPrice) > 0)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} · {money(p.monthlyPrice)} / 月
                              </option>
                            ))}
                        </SearchSelect>
                      </label>
                      <label>
                        申請優惠月費（NT$）
                        <input
                          name="offerPrice"
                          type="number"
                          min="0.01"
                          step="0.01"
                          max={
                            selectedPlan?.monthlyPrice
                              ? Number(selectedPlan.monthlyPrice) - 0.01
                              : undefined
                          }
                          required
                          placeholder="請輸入低於標準月費的金額"
                        />
                      </label>
                      <label>
                        申請原因
                        <textarea
                          name="reason"
                          required
                          maxLength={2000}
                          rows={4}
                          placeholder="說明客戶需求、談單情況與降價理由"
                        />
                      </label>
                      <button
                        className="sal-primary sal-full"
                        disabled={
                          busy ||
                          !prospects.some(
                            (l) => l.id === leadId && l.ownerId === staffId,
                          )
                        }
                      >
                        {busy ? "送出中…" : "送交主管審核 →"}
                      </button>
                    </form>
                  </section>
                  <section className="sal-panel sal-workflow">
                    <p className="sal-eyebrow">APPROVAL JOURNEY</p>
                    <h2>每一份優惠，都有清楚的依據。</h2>
                    {[
                      ["01", "專員提出申請", "指定客戶、方案與優惠月費。"],
                      ["02", "主管審核回覆", "審核結果送回專員收件夾。"],
                      ["03", "選擇核准優惠", "回到合約簽署頁套用優惠。"],
                      ["04", "簽署完成並留存", "優惠使用一次，保留審核歷程。"],
                    ].map(([n, t, d]) => (
                      <div key={n}>
                        <span>{n}</span>
                        <p>
                          <b>{t}</b>
                          <small>{d}</small>
                        </p>
                      </div>
                    ))}
                    <button onClick={() => navigate("inbox")}>
                      查看申請與回覆 →
                    </button>
                  </section>
                </div>
              )}
              {view === "inbox" && (
                <>
                  <div className="sal-toolbar">
                    <div className="sal-filter-tabs">
                      {[
                        ["ALL", "全部"],
                        ["PENDING", "待審核"],
                        ["APPROVED", "已核准"],
                        ["REJECTED", "未核准"],
                        ["USED", "已使用"],
                      ].map(([v, l]) => (
                        <button
                          key={v}
                          className={filter === v ? "active" : ""}
                          onClick={() => setFilter(v)}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                    <span>
                      {data.manager
                        ? "主管收件夾 · 本館 TO 申請"
                        : "專員收件夾 · 申請與審核回覆"}
                    </span>
                  </div>
                  <div className="sal-inbox">
                    {data.requests
                      .filter((r) => filter === "ALL" || r.status === filter)
                      .map((r) => (
                        <article key={r.id}>
                          <div className="sal-inbox-top">
                            <div>
                              <Badge status={r.status} />
                              {!r.readAt &&
                                r.status !== "PENDING" &&
                                r.requesterId === staffId && (
                                  <span className="sal-unread">新回覆</span>
                                )}
                              <small>{time(r.createdAt)}</small>
                            </div>
                            <h2>
                              {r.lead.name}
                              <span>{r.planName}</span>
                            </h2>
                          </div>
                          <div className="sal-inbox-body">
                            <div className="sal-inbox-price">
                              <span>
                                標準月費 <del>{money(r.listPrice)}</del>
                              </span>
                              <strong>
                                {money(r.offerPrice)}
                                <small>/ 月</small>
                              </strong>
                            </div>
                            <div className="sal-inbox-reason">
                              <b>申請原因</b>
                              <p>{r.reason}</p>
                              {r.reply && (
                                <div className="sal-reply">
                                  <b>
                                    審核回覆{" "}
                                    <small>
                                      {r.reviewedAt && time(r.reviewedAt)}
                                    </small>
                                  </b>
                                  <p>{r.reply}</p>
                                </div>
                              )}
                            </div>
                            <div className="sal-inbox-actions">
                              {data.manager &&
                                r.status === "PENDING" &&
                                r.requesterId !== staffId && (
                                  <button
                                    className="sal-primary"
                                    onClick={() => setReview(r)}
                                  >
                                    審核申請 →
                                  </button>
                                )}
                              {r.status === "APPROVED" &&
                                r.requesterId === staffId && (
                                  <button
                                    className="sal-primary"
                                    onClick={() => {
                                      setLeadId(r.leadId);
                                      setPlanId(r.planId);
                                      setOfferId(r.id);
                                      setCreatedAgreement("");
                                      navigate("sign");
                                    }}
                                  >
                                    準備此優惠方案
                                  </button>
                                )}
                              {r.requesterId === staffId &&
                                !r.readAt &&
                                r.status !== "PENDING" && (
                                  <button
                                    disabled={busy}
                                    onClick={() =>
                                      void act(
                                        () =>
                                          call(
                                            `/requests/${r.id}/read`,
                                            "POST",
                                          ),
                                        "已標示為已讀。",
                                      )
                                    }
                                  >
                                    標示已讀
                                  </button>
                                )}
                              {r.status === "REJECTED" &&
                                r.requesterId === staffId &&
                                prospects.some((l) => l.id === r.leadId) && (
                                  <button
                                    onClick={() => {
                                      setLeadId(r.leadId);
                                      setPlanId(r.planId);
                                      navigate("to");
                                    }}
                                  >
                                    重新提出申請
                                  </button>
                                )}
                            </div>
                          </div>
                        </article>
                      ))}
                    {!data.requests.filter(
                      (r) => filter === "ALL" || r.status === filter,
                    ).length && <Empty>此分類目前沒有申請。</Empty>}
                  </div>
                </>
              )}
            </>
          )}
          <footer className="sal-footer">
            <span>ATHENS FITNESS</span>
            <p>
              {internal
                ? "名單 = 未成交 · 客戶 = 已成交"
                : "以你的節奏，成為更好的自己。"}
            </p>
            <span>{internal ? "INTERNAL WORKSPACE" : "MOVE WITH PURPOSE"}</span>
          </footer>
        </section>
      </div>
      {newLead && (
        <Modal
          title={view === 'newLeads' ? '新增未聯絡名單' : '建立新名單'}
          onClose={() => {
            if (!busy) setNewLead(false);
          }}
        >
          <p className="sal-note">
            名單代表尚未成交的客人，完成簽約後會轉入服務客戶。
          </p>
          <form
            onSubmit={(e) => {
              const x = form(e);
              void act(async () => {
                const l = await call("/leads", "POST", { ...x, intake: view === 'newLeads' });
                setLeadId(l.id);
                setNewLead(false);
              }, "新名單已建立。");
            }}
          >
            <div className="sal-form-row">
              <label>
                姓名
                <input name="name" required maxLength={80} autoComplete="off" />
              </label>
              <label>
                電話
                <input
                  name="phone"
                  required
                  type="tel"
                  maxLength={30}
                  autoComplete="off"
                />
              </label>
            </div>
            <label>
              電子郵件（選填）
              <input name="email" type="email" maxLength={200} />
            </label>
            <SourceField source={view === 'newLeads' ? 'OTHER' : 'STORE'} disabled={busy} />
            <label>
              需求／備註
              <textarea name="note" rows={3} maxLength={3000} />
            </label>
            <p className="sal-note">
              請取得客戶同意後記錄個人資料與健康量測附件。
            </p>
            <button className="sal-primary sal-full" disabled={busy}>
              {busy ? "建立中…" : "建立名單"}
            </button>
          </form>
          {error && (
            <p className="sal-inline-error" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
      {review && (
        <Modal
          title="TO 降價審核"
          onClose={() => {
            if (!busy) setReview(null);
          }}
        >
          <div className="sal-review-summary">
            <h3>
              {review.lead.name} · {review.planName}
            </h3>
            <p>
              標準月費 {money(review.listPrice)} →{" "}
              <strong>{money(review.offerPrice)}</strong>
            </p>
            <p>{review.reason}</p>
          </div>
          <form
            onSubmit={(e) => {
              const x = form(e);
              void act(async () => {
                await call(`/requests/${review.id}/review`, "POST", x);
                setReview(null);
              }, "審核結果已送至申請人的收件夾。");
            }}
          >
            <label>
              審核結果
              <SearchSelect name="status" required>
                <option value="">請選擇審核結果</option>
                <option value="APPROVED">同意降價</option>
                <option value="REJECTED">不予核准</option>
              </SearchSelect>
            </label>
            <label>
              給專員的回覆
              <textarea
                name="reply"
                required
                rows={3}
                maxLength={2000}
                placeholder="說明核准條件或未核准原因"
              />
            </label>
            <button className="sal-primary sal-full" disabled={busy}>
              確認並回覆
            </button>
          </form>
          {error && (
            <p className="sal-inline-error" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
      {agreement && (
        <Modal title="已簽署合約副本" onClose={() => setAgreement(null)}>
          <div className="sal-agreement">
            <p className="sal-eyebrow">ATHENS · SIGNED AGREEMENT</p>
            <h2>{agreement.title}</h2>
            <p>
              簽署人：{agreement.signerName} · {time(agreement.signedAt)}
            </p>
            <p>
              方案：{agreement.planName} · 約定月費：
              {money(agreement.agreedPrice)}
            </p>
            <small>簽署編號 {agreement.id}</small>
            <ContractDownloads title={agreement.title} body={agreement.terms} signed={agreement} />
            <div className="sal-terms print-terms">{agreement.terms}</div>
            <div className="sal-saved-signature">
              <SignatureDrawing strokes={agreement.signature} />
            </div>
            <p className="sal-note">
              本紀錄保存簽署時的方案、價格、條款與筆跡，不代表付款證明。
            </p>
          </div>
          <button className="sal-primary" onClick={() => window.print()}>
            列印／另存 PDF
          </button>
        </Modal>
      )}
    </div>
  );
}

function Files({
  lead,
  busy,
  upload,
  download,
}: {
  lead: Lead;
  busy: boolean;
  upload: (f: File | undefined, k: string) => void;
  download: (id: string, n: string) => void;
}) {
  const [kind, setKind] = useState("GFP");
  return (
    <section className="sal-detail-section">
      <div className="sal-section-title">
        <h3>GFP & InBody</h3>
        <span>PDF / PNG / JPEG · 每份 ≤ 2 MB</span>
      </div>
      <div className="sal-upload">
        <SearchSelect
          aria-label="附件類型"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="GFP">GFP</option>
          <option value="INBODY">InBody</option>
        </SearchSelect>
        <label className={`sal-file-button ${busy ? "disabled" : ""}`}>
          ＋ 上傳附件
          <input
            type="file"
            aria-label="上傳 GFP 或 InBody 附件"
            accept="application/pdf,image/png,image/jpeg"
            disabled={busy}
            onChange={(e) => {
              upload(e.target.files?.[0], kind);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {lead.attachments.map((a) => (
        <button
          className="sal-file"
          key={a.id}
          disabled={busy}
          onClick={() => download(a.id, a.name)}
        >
          <span>{a.kind === "INBODY" ? "InBody" : a.kind}</span>
          <b>{a.name}</b>
          <small>↓ 下載</small>
        </button>
      ))}
      {!lead.attachments.length && (
        <p className="sal-note">
          尚未上傳附件。取得本人同意後再加入健康量測資料。
        </p>
      )}
    </section>
  );
}
function Followup({
  lead,
  busy,
  save,
  converted = false,
}: {
  lead: Lead;
  busy: boolean;
  save: (x: unknown) => void;
  converted?: boolean;
}) {
  const localDateValue = lead.followUpAt
    ? new Date(
        new Date(lead.followUpAt).getTime() -
          new Date(lead.followUpAt).getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : "";
  return (
    <form
      key={lead.id}
      onSubmit={(e) => {
        const x = form(e);
        if (!x.source) delete x.source;
        save({
          ...x,
          followUpAt: x.followUpAt
            ? new Date(String(x.followUpAt)).toISOString()
            : null,
        });
      }}
    >
      <div className="sal-form-row">
        {!converted && (
          <label>
            名單狀態
            <SearchSelect name="status" defaultValue={lead.status}>
              {Object.entries(statusName)
                .filter(([k]) => k !== "CONVERTED")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </SearchSelect>
          </label>
        )}
        <label>
          下次追蹤時間
          <input
            type="datetime-local"
            name="followUpAt"
            defaultValue={localDateValue}
          />
        </label>
      </div>
      <SourceField source={lead.source} disabled={busy} />
      <label>
        {converted ? "服務與續約追蹤紀錄" : "需求與追蹤紀錄"}
        <textarea
          name="note"
          rows={3}
          maxLength={3000}
          defaultValue={lead.note}
        />
      </label>
      <button disabled={busy} className="sal-secondary">
        儲存追蹤紀錄
      </button>
    </form>
  );
}
function LeadDetail({
  lead,
  busy,
  save,
  visit,
  upload,
  download,
  onSign,
  onTo,
  own,
}: {
  lead: Lead;
  busy: boolean;
  save: (x: unknown) => void;
  visit: (x: unknown) => Promise<boolean>;
  upload: (f: File | undefined, k: string) => void;
  download: (id: string, n: string) => void;
  onSign: () => void;
  onTo: () => void;
  own: boolean;
}) {
  const [visitNote, setVisitNote] = useState("");
  return (
    <section className="sal-panel sal-detail">
      <div className="sal-detail-heading">
        <div className="sal-avatar">{lead.name.slice(0, 1)}</div>
        <div>
          <h2>{lead.name}</h2>
          <p className="sal-phone">{lead.phone}</p>
          {lead.email && <p>{lead.email}</p>}
        </div>
        <Badge status={lead.status} />
      </div>
      <SourceBadge source={lead.source} />
      <LeadInformation lead={lead} busy={busy} save={save} />
      <Files lead={lead} busy={busy} upload={upload} download={download} />
      <details className="sal-detail-section sal-visit-details">
        <summary>入館與參觀歷程（{lead.visits.length}）</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void visit({ note: visitNote }).then((ok) => {
              if (ok) setVisitNote("");
            });
          }}
        >
          <label>
            本次入館紀錄
            <textarea
              rows={2}
              required
              maxLength={1000}
              value={visitNote}
              onChange={(e) => setVisitNote(e.target.value)}
              placeholder="記錄參觀目的、接待與談單情況"
            />
          </label>
          <button disabled={busy || !visitNote.trim()}>＋ 登記本次入館</button>
        </form>
        <div className="sal-timeline">
          {lead.visits.map((v) => (
            <div key={v.id}>
              <small>{time(v.visitedAt)}</small>
              <p>{v.note}</p>
            </div>
          ))}
          {!lead.visits.length && <p className="sal-note">尚無入館紀錄。</p>}
        </div>
      </details>
      {own && (
        <div className="sal-detail-actions">
          <button onClick={onTo}>提出 TO 申請</button>
          <button className="sal-primary" onClick={onSign}>
            準備簽約方案
          </button>
        </div>
      )}
    </section>
  );
}
function CustomerDetail({
  customer,
  lead,
  busy,
  save,
  openAgreement,
  download,
  upload,
  track,
}: {
  customer: Customer;
  lead: Lead | undefined;
  busy: boolean;
  track: () => void;
  save: (x: unknown) => void;
  openAgreement: (id: string) => void;
  download: (id: string, n: string) => void;
  upload: (f: File | undefined, k: string) => void;
}) {
  return (
    <section className="sal-panel sal-detail" key={customer.id}>
      <div className="sal-detail-heading">
        <div className="sal-avatar">{customer.name.slice(0, 1)}</div>
        <div>
          <h2>{customer.name}</h2>
          <p className="sal-phone">{customer.phone}</p>
          {customer.email && <p>{customer.email}</p>}
        </div>
        <Badge status="CONVERTED" />
      </div>
      {lead && <><SourceBadge source={lead.source} /><ContactHistory lead={lead} busy={busy} onContact={() => {}} /></>}
      <h3>會籍與合約</h3>
      {customer.memberships.map((m) => (
        <div className="sal-membership" key={m.id}>
          <div>
            <b>{m.passPlan.name}</b>
            <span>
              {
                (
                  {
                    ACTIVE: "有效",
                    PAUSED: "暫停",
                    EXPIRED: "到期",
                    CANCELLED: "取消",
                  } as Record<string, string>
                )[m.status]
              }
            </span>
          </div>
          <p>
            {day(m.contractStart)} —{" "}
            {m.contractEnd ? day(m.contractEnd) : "無固定到期日"}
          </p>
          <small>
            已付款至：{day(m.paidThrough)}
            {!m.paidThrough && "（待櫃台確認）"}
          </small>
        </div>
      ))}
      {!customer.memberships.length && (
        <p className="sal-note">此客戶目前沒有會籍合約。</p>
      )}
      {lead?.contract && (
        <button
          className="sal-secondary"
          disabled={busy}
          onClick={() => openAgreement(lead.contract!.id)}
        >
          檢視已簽署合約與手寫簽名 ↗
        </button>
      )}
      {lead ? (
        <>
          <section className="sal-detail-section">
            <h3>服務與續約追蹤</h3>
            <Followup lead={lead} busy={busy} save={save} converted />
          </section>
          <Files lead={lead} busy={busy} upload={upload} download={download} />
          <section className="sal-detail-section">
            <h3>成交前入館歷程</h3>
            <div className="sal-timeline">
              {lead.visits.map((v) => (
                <div key={v.id}>
                  <small>{time(v.visitedAt)}</small>
                  <p>{v.note}</p>
                </div>
              ))}
              {!lead.visits.length && <p className="sal-note">尚無歷程。</p>}
            </div>
          </section>
        </>
      ) : (
        <div>
          <p className="sal-note">
            既有 POS 成交客戶，可建立追蹤檔案以記錄服務、續約與附件。
          </p>
          <button disabled={busy} onClick={track}>
            建立服務追蹤檔案
          </button>
        </div>
      )}
    </section>
  );
}
