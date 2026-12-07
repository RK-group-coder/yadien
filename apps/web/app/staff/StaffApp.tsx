'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SalesApp, { type SalesView } from '../sales/SalesApp';
import SwipeHeader from '../sales/SwipeHeader';
import { workspaceDestination } from '../sales/headerGesture';
import { managerLocation, managerUrl, type ManagerSection } from '../manager/navigation';
import ManagerPayroll from '../manager/ManagerPayroll';
import StaffMarketing, { type MarketingView } from './StaffMarketing';
import PillNavContent from '../components/PillNavContent';
import { ApiError, type BranchInfo } from '../member/api';
import { errorMessage } from '../member/errors';
import { addDaysTo, fmtDate, localDateOf, localTimeOf, money } from '../member/format';
import { IconBack, IconCalendar, IconCalendarCheck, IconChevron, IconClass, IconCoffee, IconContract, IconGroup, IconIdCard, IconMenu, IconPerson, IconReceipt, IconSearch, IconSettings } from '../member/icons';
import { IconBell } from './staffIcons';
import { createStaffApi, type CounterOrder, type DaySession, type RosterRow, type StaffMe } from './staffApi';
import StaffContracts from './StaffContracts';
import StaffCourses from './StaffCourses';
import StaffInsights from './StaffInsights';
import { StaffBookings, StaffMembers } from './StaffLists';
import StaffPos from './StaffPos';
import StaffAccounts from './StaffAccounts';
import type { PickedMember } from './StaffShared';
import { STAFF_PATHS, staffRouteFromPath, staffTabFromRoute, type StaffRoute, type StaffTab } from './routes';

/** 店內頁：今日課程（報到核銷、停課）、取餐訂單、課程管理（週課表、課程項目、預約規則）、流量統計與合約設定。 */
export interface StaffAppProps { apiUrl: string; tenantId: string; branchId: string; staffId: string; initialRoute: StaffRoute; managerMode?: boolean; initialManagerView?: ManagerSection | null }

type Tab = StaffTab;
const REFRESH_MS = 20_000;
const STOP_PHRASE = '確定停課';
const ORDER_COLUMNS = [
  { key: 'PLACED', title: '等待製作', hint: '收到訂單，開始製作' },
  { key: 'READY', title: '可取餐', hint: '會員報取餐號碼後收款' },
  { key: 'DONE', title: '已完成', hint: '已取餐與已取消' },
] as const;

const maskPhone = (p: string) => (p.length >= 7 ? `${p.slice(0, 4)}***${p.slice(-3)}` : p);

export default function StaffApp(props: StaffAppProps) {
  const api = useMemo(() => createStaffApi(props), [props.apiUrl, props.tenantId, props.branchId, props.staffId]); // eslint-disable-line react-hooks/exhaustive-deps

  const [me, setMe] = useState<StaffMe | null>(null);
  const [branch, setBranch] = useState<BranchInfo | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [route, setRoute] = useState<StaffRoute>(props.initialRoute);
  const [managerSection, setManagerSection] = useState<ManagerSection | null>(props.initialManagerView !== undefined ? props.initialManagerView : props.managerMode ? 'overview' : null);
  const [marketingView, setMarketingView] = useState<MarketingView>('notifications');
  const salesLeaveGuard = useRef<(() => boolean) | null>(null);
  const registerLeaveGuard = useCallback((guard: (() => boolean) | null) => { salesLeaveGuard.current = guard; }, []);
  const currentUrl = useRef('');
  const managerRoot = useRef<HTMLElement>(null);
  const [managerMotion, setManagerMotion] = useState('idle');
  const tab = staffTabFromRoute(route);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [sessions, setSessions] = useState<DaySession[] | null>(null);
  const [orders, setOrders] = useState<CounterOrder[] | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  const [stopTyped, setStopTyped] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [toast, setToast] = useState<{ msg: string; error: boolean; id: number } | null>(null);
  const [insideCount, setInsideCount] = useState<number | null>(null);
  const [posMember, setPosMember] = useState<PickedMember | null>(null);
  const clearPosMember = useCallback(() => setPosMember(null), []);

  useEffect(() => {
    if (props.managerMode) {
      const location = managerLocation(new URLSearchParams(window.location.search));
      setRoute(location.route); setManagerSection(location.section);
      currentUrl.current = window.location.href;
      const pop = () => {
        if (salesLeaveGuard.current && !salesLeaveGuard.current()) {
          window.history.pushState(window.history.state, '', currentUrl.current); return;
        }
        const next = managerLocation(new URLSearchParams(window.location.search));
        setRoute(next.route); setManagerSection(next.section); setSidebarOpen(false);
        currentUrl.current = window.location.href;
      };
      window.addEventListener('popstate', pop);
      return () => window.removeEventListener('popstate', pop);
    }
    if (window.location.pathname === '/staff' || window.location.pathname === '/staff/') {
      window.history.replaceState(window.history.state, '', `${STAFF_PATHS.sessions}${window.location.search}${window.location.hash}`);
    }
    const onPopState = () => setRoute(staffRouteFromPath(window.location.pathname) ?? 'sessions');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [props.managerMode]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [sidebarOpen]);

  const flash = useCallback((msg: string, error = false) => setToast({ msg, error, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 3600 : 2400);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const tz = branch?.timezone ?? 'Asia/Taipei';
  const today = localDateOf(now, tz);
  const day = date ?? today;

  useEffect(() => {
    (async () => {
      try {
        const [m, b] = await Promise.all([api.me(), api.branch()]);
        setMe(m);
        setBranch(b);
      } catch (e) {
        setFatal(errorMessage(e));
      }
    })();
  }, [api]);

  const refresh = useCallback(async () => {
    const [s, o] = await Promise.allSettled([api.sessions(day), api.orders(day)]);
    if (s.status === 'fulfilled') setSessions(s.value.sessions);
    if (o.status === 'fulfilled') setOrders(o.value);
    api.inside().then((i) => setInsideCount(i.count), () => undefined);
    const failed = [s, o].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) flash(errorMessage(failed.reason), true);
    else setUpdatedAt(new Date());
  }, [api, day, flash]);

  useEffect(() => {
    if (!branch) return;
    setSessions(null);
    setOrders(null);
    void refresh();
    const t = setInterval(() => void refresh(), REFRESH_MS);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [branch, refresh]);

  const perms = me?.role.permissions ?? [];
  const can = (p: string) => perms.includes('*') || perms.includes(p);
  const managerAllowed = props.managerMode && can('sales.approve');
  const payrollAllowed = props.managerMode && can('coach-payroll.manage');
  useEffect(() => {
    if (!me) return;
    const has = (permission: string) => me.role.permissions.includes('*') || me.role.permissions.includes(permission);
    const denied = (tab === 'pos' && !has('pos.sell')) || (tab === 'insights' && !has('traffic.view') && !has('visits.manage'));
    if (!denied) return;
    window.history.replaceState(window.history.state, '', props.managerMode ? managerUrl(window.location.search, managerSection, 'sessions') : `${STAFF_PATHS.sessions}${window.location.search}${window.location.hash}`);
    setRoute('sessions');
    flash('沒有權限開啟此分頁', true);
  }, [me, tab, flash, props.managerMode, managerSection]);

  // ---------- derived ----------
  const q = query.trim().toLowerCase();
  const matchMember = (m: { name: string; phone: string }) => !q || m.name.toLowerCase().includes(q) || m.phone.includes(q);
  const visibleSessions = (sessions ?? []).filter((s) => !q || s.course.toLowerCase().includes(q) || s.coach.name.toLowerCase().includes(q) || s.bookings.some((b) => matchMember(b.member)));
  // default selection: the next class that hasn't ended, else the last one
  const nowMs = now.getTime();
  const endMs = (s: DaySession) => new Date(s.startAt).getTime() + s.minutes * 60_000;
  const sel =
    visibleSessions.find((s) => s.id === selId) ??
    visibleSessions.find((s) => s.status === 'NORMAL' && endMs(s) > nowMs) ??
    visibleSessions[visibleSessions.length - 1] ??
    null;
  const visibleOrders = (orders ?? []).filter((o) => !q || o.pickupCode.includes(q) || matchMember(o.member) || o.items.some((i) => i.name.includes(q)));
  const pendingOrders = (orders ?? []).filter((o) => o.status === 'PLACED' || o.status === 'READY').length;
  const toCheckIn = (sessions ?? []).filter((s) => s.status === 'NORMAL').reduce((n, s) => n + s.bookings.filter((b) => b.status === 'BOOKED').length, 0);
  const selectRoute = (next: StaffRoute) => {
    if (props.managerMode) {
      if (salesLeaveGuard.current && !salesLeaveGuard.current()) return;
      window.history.pushState(window.history.state, '', managerUrl(window.location.search, null, next));
      currentUrl.current = window.location.href;
      setManagerSection(null); setRoute(next); setSidebarOpen(false); return;
    }
    if (next !== route) {
      window.history.pushState(window.history.state, '', `${STAFF_PATHS[next]}${window.location.search}${window.location.hash}`);
      setRoute(next);
    }
    setSidebarOpen(false);
  };
  const selectTab = (next: Tab) => selectRoute(next);
  const selectManager = (next: ManagerSection, confirmed = false) => {
    if (!confirmed && salesLeaveGuard.current && !salesLeaveGuard.current()) return;
    if (next === 'contracts') { selectRoute('contracts'); return; }
    window.history.pushState(window.history.state, '', managerUrl(window.location.search, next, route));
    currentUrl.current = window.location.href;
    setManagerSection(next); setSidebarOpen(false);
  };

  function sessionPhase(s: DaySession) {
    if (s.status === 'CANCELLED') return { label: '已停課', tone: 'off' };
    const start = new Date(s.startAt).getTime();
    if (nowMs < start) {
      const mins = Math.round((start - nowMs) / 60_000);
      return { label: mins <= 60 ? `${mins} 分鐘後開始` : '即將開始', tone: mins <= 30 ? 'soon' : 'later' };
    }
    if (nowMs < endMs(s)) return { label: '上課中', tone: 'live' };
    return { label: '已結束', tone: 'past' };
  }

  // ---------- actions ----------
  async function run(id: string, fn: () => Promise<unknown>, ok: string) {
    if (busyId) return;
    setBusyId(id);
    try {
      await fn();
      flash(ok);
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusyId(null);
      void refresh();
    }
  }
  const checkIn = (b: RosterRow) => run(b.id, () => api.redeem(b.id), `${b.member.name} 已報到`);
  const orderReady = (o: CounterOrder) => run(o.id, () => api.orderReady(o.id), `取餐號 ${o.pickupCode} 製作完成`);
  const orderPicked = (o: CounterOrder) => run(o.id, () => api.orderPickedUp(o.id), `取餐號 ${o.pickupCode} 已取餐，收款 ${money(o.total)}`);
  async function stopSession() {
    const s = sessions?.find((x) => x.id === stopId);
    if (!s || stopTyped.trim() !== STOP_PHRASE || busyId) return;
    setBusyId(s.id);
    try {
      const r = await api.cancelSession(s.id);
      flash(`已停課，${r.refunded} 位會員的點數／堂數已退回`);
      setStopId(null);
    } catch (e) {
      flash(errorMessage(e), true);
      if (e instanceof ApiError && e.code === 'SESSION_ALREADY_CANCELLED') setStopId(null);
    } finally {
      setBusyId(null);
      void refresh();
    }
  }
  useEffect(() => setStopTyped(''), [stopId]);

  // ================= render =================
  if (fatal) {
    return (
      <main className="staff-app" style={{ justifyContent: 'center', padding: 28 }}>
        <div className="empty">
          <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>無法開啟店內頁面</span>
          <span className="muted" style={{ fontSize: 14 }}>{fatal}</span>
          <button className="press primary-btn" style={{ height: 50, padding: '0 26px' }} onClick={() => window.location.reload()}>重新整理</button>
        </div>
      </main>
    );
  }

  const ago = updatedAt ? Math.max(0, Math.round((nowMs - updatedAt.getTime()) / 1000)) : null;
  const navGroups: { title: string; items: { tab: Tab; label: string; icon: React.ReactNode; badge?: number; show?: boolean }[] }[] = [
    { title: '今日', items: [
      { tab: 'sessions', label: '課程報到', icon: <IconClass size={20} />, badge: sessions ? toCheckIn : 0 },
      { tab: 'orders', label: '取餐訂單', icon: <IconCoffee size={20} />, badge: orders ? pendingOrders : 0 },
      { tab: 'bookings', label: '預約管理', icon: <IconCalendarCheck size={20} /> },
    ] },
    { title: '營運', items: [
      { tab: 'courses', label: '課表與排課', icon: <IconCalendar size={20} /> },
      { tab: 'members', label: '會員管理', icon: <IconPerson size={20} /> },
      { tab: 'pos', label: '銷售 POS', icon: <IconReceipt size={20} />, show: can('pos.sell') },
      { tab: 'marketing', label: '行銷與通知', icon: <IconBell size={20} /> },
    ] },
    { title: '報表', items: [
      { tab: 'insights', label: '流量統計', icon: <IconGroup size={20} />, show: can('traffic.view') || can('visits.manage') },
    ] },
    { title: '設定', items: [
      { tab: 'settings', label: '系統設定', icon: <IconSettings size={20} />, show: !props.managerMode },
      { tab: 'contracts', label: '合約設定', icon: <IconContract size={20} /> },
      { tab: 'accounts', label: '權限管理', icon: <IconIdCard size={20} /> },
    ] },
  ];
  const PAGE: Record<Tab, { title: string; desc: string }> = {
    sessions: { title: '課程報到', desc: '當日課程名單、報到核銷與停課' },
    orders: { title: '取餐訂單', desc: '會員預約的餐點，製作完成後通知取餐' },
    bookings: { title: '預約管理', desc: '預約明細、課程檢視、代約與取消' },
    courses: { title: '課表與排課', desc: '週課表、課程項目、教練、場租與預約規則' },
    members: { title: '會員管理', desc: '會員資料、方案、儲值、請假與轉讓' },
    pos: { title: '銷售 POS', desc: '櫃台結帳、今日銷售與商品設定' },
    marketing: { title: '行銷與通知', desc: '推播通知、App 輪播廣告與折扣碼' },
    insights: { title: '流量統計', desc: '館內人數、單日與單月入館分析' },
    settings: { title: '系統設定', desc: '會館資料、自動化提醒、單據與會員欄位' },
    contracts: { title: '合約設定', desc: '會員規章與各方案合約的版本管理' },
    accounts: { title: '權限管理', desc: '管理帳號、角色與操作權限' },
  };
  return (
    <main ref={managerRoot} className={`staff-app ${props.managerMode ? `manager-root manager-${managerMotion}` : ''}`}>
      {props.managerMode ? <SwipeHeader className="staff-header manager-header" brandTitle={branch?.name ?? '主管工作台'} brandCaption="ATHENS FITNESS · 主管"
        destination={workspaceDestination(true, true, { tenant: props.tenantId, branch: props.branchId, staff: props.staffId })}
        disabled={!!busyId || !!stopId || sidebarOpen}
        beforeSwitch={() => !salesLeaveGuard.current || salesLeaveGuard.current()}
        onMotion={(offset, phase) => { managerRoot.current?.style.setProperty('--swipe-x', `${offset}px`); setManagerMotion(phase); }}>
        <button className="press staff-sidebar-toggle" type="button" aria-label="開啟店內選單" aria-expanded={sidebarOpen} aria-controls="staff-sidebar" onClick={() => setSidebarOpen(true)}><IconMenu size={22} /></button>
        <div className="staff-header-stats">
          <button className="press staff-stat staff-stat-live" onClick={() => selectTab('insights')}><span className="serif">{insideCount ?? '–'}</span>館內人數</button>
          <span className="staff-stat"><span className="serif">{sessions ? toCheckIn : '–'}</span>待報到</span>
          <span className="staff-stat"><span className="serif">{orders ? pendingOrders : '–'}</span>待取餐</span>
          <span className="staff-stat staff-clock"><span className="serif">{localTimeOf(now, tz)}</span>{fmtDate(today).replace(/ /g, '')}</span>
        </div>
        <div className="staff-header-user"><span className="staff-user-name">{me?.name ?? ''}</span>{me && <span className="hud-tier">{me.role.name}</span>}</div>
      </SwipeHeader> : <header className="staff-header">
        <span className="hud-deco" aria-hidden="true"><span className="brand-mark staff-watermark" /></span>
        <button className="press staff-sidebar-toggle" type="button" aria-label="開啟店內選單" aria-expanded={sidebarOpen} aria-controls="staff-sidebar" onClick={() => setSidebarOpen(true)}><IconMenu size={22} /></button>
        <div className="staff-header-brand">
          <span className="brand-mark staff-logo" role="img" aria-label="Athens Fitness" />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span className="hud-brand">ATHENS FITNESS · 店內</span>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{branch?.name ?? ''}</span>
          </span>
        </div>
        <div className="staff-header-stats">
          <button className="press staff-stat staff-stat-live" onClick={() => selectTab('insights')}><span className="serif">{insideCount ?? '–'}</span>館內人數</button>
          <span className="staff-stat"><span className="serif">{sessions ? toCheckIn : '–'}</span>待報到</span>
          <span className="staff-stat"><span className="serif">{orders ? pendingOrders : '–'}</span>待取餐</span>
          <span className="staff-stat staff-clock"><span className="serif">{localTimeOf(now, tz)}</span>{fmtDate(today).replace(/ /g, '')}</span>
        </div>
        <div className="staff-header-user">
          <span className="staff-user-name">{me?.name ?? ''}</span>
          {me && <span className="hud-tier"><span aria-hidden="true" className="hud-tier-gem" />{me.role.name}</span>}
        </div>
      </header>}

      <div className="staff-workspace">
      {sidebarOpen && <button className="staff-sidebar-backdrop" type="button" aria-label="關閉店內選單" onClick={() => setSidebarOpen(false)} />}
      <aside id="staff-sidebar" className={`staff-sidebar${sidebarOpen ? ' open' : ''}`} aria-label="店內導覽">
        <div className="staff-sidebar-head">
          <span>{props.managerMode ? '店內與主管功能' : '店內功能'}</span>
          <button className="press staff-sidebar-close" type="button" aria-label="關閉店內選單" onClick={() => setSidebarOpen(false)}>×</button>
        </div>
        <nav className="staff-tabs ath-pill-sidebar" aria-label="店內功能">
          {(managerAllowed || payrollAllowed) && <div className="staff-nav-group">
            <span className="staff-nav-title">主管管理</span>
            {managerAllowed && ([['overview', '營運總覽', <IconGroup key="overview" size={20} />], ['newLeads', '新名單管理', <IconPerson key="newLeads" size={20} />], ['leads', '銷售與客戶', <IconReceipt key="leads" size={20} />]] as const).map(([view, label, icon]) => {
              const active = managerSection === view || (view === 'leads' && !!managerSection && !['overview', 'newLeads', 'payroll'].includes(managerSection));
              return <button key={view} type="button" className={`press staff-tab ath-pill${active ? ' on' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => selectManager(view)}><PillNavContent icon={icon} label={label} /></button>;
            })}
            {payrollAllowed && <button type="button" className={`press staff-tab ath-pill${managerSection === 'payroll' ? ' on' : ''}`} aria-current={managerSection === 'payroll' ? 'page' : undefined} onClick={() => selectManager('payroll')}><PillNavContent icon={<IconReceipt size={20} />} label="月底結算" /></button>}
          </div>}
          {navGroups.map((g) => (
            <div key={g.title} className="staff-nav-group">
              <span className="staff-nav-title">{g.title}</span>
              {g.items.filter((it) => it.show !== false).map((it) => (
                <button key={it.tab} type="button" aria-current={(!props.managerMode || managerSection === null) && tab === it.tab ? 'page' : undefined} className={`press staff-tab ath-pill${(!props.managerMode || managerSection === null) && tab === it.tab ? ' on' : ''}`} onClick={() => selectTab(it.tab)}>
                  <PillNavContent icon={it.icon} label={it.label} badge={it.badge} />
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="staff-main">
      {props.managerMode && managerSection !== null ? (managerSection === 'payroll' ? (payrollAllowed ? <ManagerPayroll config={props} timezone={tz} /> : <div className="staff-board"><p role="status">{me ? '此帳號沒有教練薪資結算權限。' : '正在載入帳號權限…'}</p></div>) : managerAllowed ? <SalesApp apiUrl={props.apiUrl} tenantId={props.tenantId} branchId={props.branchId} staffId={props.staffId}
        initialManager internalPage demo={process.env.NODE_ENV !== 'production'} embeddedView={managerSection} onEmbeddedNavigate={v => selectManager(v, true)} registerLeaveGuard={registerLeaveGuard} />
        : <div className="staff-board"><p role="status">{me ? '此帳號沒有主管權限，請使用左側已授權的店內功能。' : '正在載入帳號權限…'}</p></div>) : <>
      <header className="staff-page-head">
        <h1 className="serif">{PAGE[tab].title}</h1>
        <p className="muted">{PAGE[tab].desc}</p>
      </header>
      {(tab === 'sessions' || tab === 'orders') && <div className="staff-toolbar">
        <div className="staff-day" role="group" aria-label="日期">
          <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(day, -1))} aria-label="前一天"><IconBack size={18} /></button>
          <button className="press staff-day-label" onClick={() => setDate(null)} aria-label="回到今天">{day === today ? '今天' : fmtDate(day)}</button>
          <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(day, 1))} aria-label="後一天"><IconChevron size={18} /></button>
        </div>
        <label className="staff-search ath-field-shell">
          <IconSearch size={18} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
          <span className="sr-only">搜尋</span>
          <input type="search" placeholder={tab === 'orders' ? '取餐號、會員姓名或電話' : '會員姓名、電話、課程或教練'} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="press staff-refresh" onClick={() => void refresh()}>
          重新整理{ago !== null && <span className="muted">{ago < 5 ? '剛剛' : `${ago} 秒前`}</span>}
        </button>
      </div>}

      {tab === 'sessions' && renderSessions()}
      {tab === 'orders' && renderOrders()}
      {tab === 'bookings' && branch && <StaffBookings api={api} tz={tz} today={today} flash={flash} />}
      {tab === 'members' && branch && <StaffMembers api={api} tz={tz} today={today} flash={flash} onSell={can('pos.sell') ? (m) => { setPosMember(m); selectTab('pos'); } : undefined} />}
      {tab === 'pos' && branch && can('pos.sell') && <StaffPos api={api} tz={tz} today={today} flash={flash} preset={posMember} onPresetUsed={clearPosMember} view={route === 'pos-sales' ? 'sales' : route === 'pos-products' ? 'products' : 'till'} onViewChange={(view) => selectRoute(view === 'till' ? 'pos' : `pos-${view}`)} />}
      {tab === 'accounts' && <StaffAccounts api={api} flash={flash} view={route === 'accounts-roles' ? 'roles' : 'staff'} onViewChange={(view) => selectRoute(view === 'staff' ? 'accounts' : 'accounts-roles')} />}
      {tab === 'courses' && branch && <StaffCourses api={api} tz={tz} today={today} flash={flash} view={route === 'courses-items' ? 'courses' : route === 'courses-coaches' ? 'coaches' : route === 'courses-rules' ? 'rules' : 'week'} onViewChange={(view) => selectRoute(view === 'week' ? 'courses' : view === 'courses' ? 'courses-items' : `courses-${view}`)} />}
      {tab === 'insights' && branch && (can('traffic.view') || can('visits.manage')) && <StaffInsights api={api} tz={tz} today={today} canCheckIn={can('visits.manage')} flash={flash} onInsideChange={setInsideCount} view={route === 'insights-day' ? 'day' : route === 'insights-month' ? 'month' : 'now'} onViewChange={(view) => selectRoute(view === 'now' ? 'insights' : `insights-${view}`)} />}
      {tab === 'contracts' && <StaffContracts api={api} tz={tz} flash={flash} />}
      {tab === 'marketing' && branch && <StaffMarketing api={api} tz={tz} today={today} flash={flash} view={marketingView} onViewChange={setMarketingView} />}
      {tab === 'settings' && <div className="staff-board"><p className="muted">系統設定介面尚未建置；目前可使用課表內的預約規則與合約設定。</p></div>}
      </>}
      </div>
      </div>

      {stopId && renderStopSheet()}
      <div aria-live="polite" role="status" className="sr-only">{toast?.msg}</div>
      {toast && <div key={toast.id} className={`toast sheet staff-toast${toast.error ? ' error' : ''}`} aria-hidden="true">{toast.msg}</div>}
    </main>
  );

  // ---------- sessions ----------
  function renderSessions() {
    if (sessions === null) return <div className="staff-board"><div className="skeleton" style={{ height: 320, borderRadius: 20 }} /></div>;
    if (visibleSessions.length === 0) {
      return (
        <div className="staff-board">
          <div className="empty"><span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>{q ? '找不到符合的課程或會員' : '這天沒有排課'}</span></div>
        </div>
      );
    }
    return (
      <div className="staff-board staff-sessions">
        <ol className="staff-session-list" aria-label="課程">
          {visibleSessions.map((s) => {
            const ph = sessionPhase(s);
            const checked = s.bookings.filter((b) => b.status === 'REDEEMED').length;
            const live = s.bookings.filter((b) => b.status !== 'CANCELLED').length;
            const short = s.status === 'NORMAL' && live < s.minSize;
            return (
              <li key={s.id}>
                <button className={`press staff-session-card tone-${ph.tone}${sel?.id === s.id ? ' on' : ''}`} aria-pressed={sel?.id === s.id} onClick={() => setSelId(s.id)}>
                  <span className="staff-session-time serif">{localTimeOf(s.startAt, tz)}</span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span style={{ fontSize: 15, fontWeight: 700 }}>{s.course}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{s.coach.name} · {s.room.name} · {s.minutes} 分鐘</span>
                    <span className="staff-meter" aria-label={`已報到 ${checked}，預約 ${live} / ${s.capacity}`}>
                      <span style={{ width: `${(live / s.capacity) * 100}%` }} />
                      <span className="done" style={{ width: `${(checked / s.capacity) * 100}%` }} />
                    </span>
                  </span>
                  <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <span className={`staff-chip tone-${ph.tone}`}>{ph.label}</span>
                    <span style={{ fontSize: 12 }}><b>{checked}</b>/{live} 報到{short ? <span className="staff-warn"> · 未達 {s.minSize} 人</span> : ''}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {sel && renderRoster(sel)}
      </div>
    );
  }

  function renderRoster(s: DaySession) {
    const ph = sessionPhase(s);
    const rows = s.bookings.filter((b) => b.status !== 'CANCELLED' && matchMember(b.member));
    const cancelled = s.bookings.filter((b) => b.status === 'CANCELLED');
    return (
      <section className="staff-roster" aria-label={`${s.course} 名單`}>
        <div className="staff-roster-head">
          {s.coach.avatarUrl ? <img src={s.coach.avatarUrl} alt="" className="staff-coach-avatar" /> : <span className="staff-coach-avatar serif">{s.coach.name.charAt(0)}</span>}
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{localTimeOf(s.startAt, tz)} {s.course}</span>
            <span className="muted" style={{ fontSize: 13 }}>
              {s.coach.name} · {s.room.name}{s.room.tier === 'VIP' ? '（VIP）' : ''} · {s.category.name} · 預約 {s.bookedCount}/{s.capacity}
            </span>
          </span>
          {s.status === 'NORMAL' && ph.tone !== 'past' && (
            <button className="press staff-stop-btn" onClick={() => setStopId(s.id)}>停課</button>
          )}
        </div>
        {rows.length === 0 && <p className="muted" style={{ margin: '18px 4px', fontSize: 14 }}>{s.status === 'CANCELLED' ? '這堂課已停課，預約都已退回。' : q ? '名單中沒有符合的會員。' : '還沒有人預約。'}</p>}
        <ul className="staff-roster-list">
          {rows.map((b) => (
            <li key={b.id} className={`staff-roster-row${b.status === 'REDEEMED' ? ' done' : ''}`}>
              <span className="staff-member-initial serif" aria-hidden="true">{b.member.name.charAt(0)}</span>
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 15, fontWeight: 500 }}>{b.member.name}</span>
                <span className="muted" style={{ fontSize: 12 }}>{maskPhone(b.member.phone)} · {b.paymentSource === 'WALLET' ? '點數' : '月費方案'}</span>
              </span>
              {b.status === 'REDEEMED' ? (
                <span className="staff-chip tone-live">已報到 ✓</span>
              ) : (
                <button className="press staff-action" disabled={busyId !== null || s.status !== 'NORMAL'} onClick={() => void checkIn(b)}>
                  {busyId === b.id ? '處理中…' : '報到核銷'}
                </button>
              )}
            </li>
          ))}
        </ul>
        {cancelled.length > 0 && (
          <details className="staff-cancelled">
            <summary>已取消 {cancelled.length} 位</summary>
            <ul>
              {cancelled.map((b) => (
                <li key={b.id}>{b.member.name} · {maskPhone(b.member.phone)} · {b.cancelReason === 'SESSION_CANCELLED' ? '停課退還' : '會員取消'}</li>
              ))}
            </ul>
          </details>
        )}
      </section>
    );
  }

  // ---------- orders ----------
  function renderOrders() {
    if (orders === null) return <div className="staff-board"><div className="skeleton" style={{ height: 320, borderRadius: 20 }} /></div>;
    const col = (k: (typeof ORDER_COLUMNS)[number]['key']) =>
      visibleOrders.filter((o) => (k === 'DONE' ? o.status === 'PICKED_UP' || o.status === 'CANCELLED' : o.status === k));
    return (
      <div className="staff-board staff-orders">
        {ORDER_COLUMNS.map((c) => {
          const list = col(c.key);
          return (
            <section key={c.key} className={`staff-order-col col-${c.key.toLowerCase()}`} aria-label={c.title}>
              <div className="staff-order-col-head">
                <span className="serif" style={{ fontSize: 17, fontWeight: 700 }}>{c.title}</span>
                <span className="staff-count">{list.length}</span>
                <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>{c.hint}</span>
              </div>
              {list.length === 0 && <p className="muted" style={{ margin: '10px 4px', fontSize: 13 }}>沒有訂單</p>}
              {list.map((o) => renderOrderCard(o))}
            </section>
          );
        })}
      </div>
    );
  }

  function renderOrderCard(o: CounterOrder) {
    const late = (o.status === 'PLACED' || o.status === 'READY') && new Date(o.pickupAt).getTime() < nowMs;
    const done = o.status === 'PICKED_UP' || o.status === 'CANCELLED';
    return (
      <article key={o.id} className={`staff-order-card${late ? ' late' : ''}${done ? ' done' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <span className="staff-order-code serif" aria-label={`取餐號 ${o.pickupCode}`}>{o.pickupCode}</span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{localTimeOf(o.pickupAt, tz)} 取餐{late && <span className="staff-warn"> · 已過取餐時間</span>}</span>
            <span className="muted" style={{ fontSize: 12 }}>{o.member.name} · {maskPhone(o.member.phone)}</span>
          </span>
          {done && <span className={`staff-chip ${o.status === 'CANCELLED' ? 'tone-off' : 'tone-past'}`}>{o.status === 'CANCELLED' ? '已取消' : '已取餐'}</span>}
        </div>
        <ul className="staff-order-items">
          {o.items.map((i) => <li key={i.menuItemId}><span>{i.name}</span><b>×{i.qty}</b></li>)}
        </ul>
        {o.note && <p className="staff-order-note">備註：{o.note}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 13 }}>{o.status === 'PICKED_UP' ? '已收款' : '櫃台收款'} <b>{money(o.total)}</b></span>
          {o.status === 'PLACED' && (
            <button className="press staff-action" style={{ marginLeft: 'auto' }} disabled={busyId !== null} onClick={() => void orderReady(o)}>
              {busyId === o.id ? '處理中…' : '製作完成'}
            </button>
          )}
          {o.status === 'READY' && (
            <button className="press staff-action strong" style={{ marginLeft: 'auto' }} disabled={busyId !== null} onClick={() => void orderPicked(o)}>
              {busyId === o.id ? '處理中…' : '已取餐・收款'}
            </button>
          )}
        </div>
      </article>
    );
  }

  function renderStopSheet() {
    const s = sessions?.find((x) => x.id === stopId);
    if (!s) return null;
    const live = s.bookings.filter((b) => b.status === 'BOOKED').length;
    const ok = stopTyped.trim() === STOP_PHRASE;
    return (
      <div className="sheet-bg staff-stop-sheet" onClick={(e) => e.target === e.currentTarget && !busyId && setStopId(null)}>
        <form
          className="sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stop-title"
          onSubmit={(e) => {
            e.preventDefault();
            void stopSession();
          }}
          style={{ width: '100%', maxWidth: 520, margin: '0 auto', padding: '26px 22px calc(30px + var(--sab))', borderRadius: '24px 24px 0 0', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <span id="stop-title" className="serif" style={{ fontSize: 22, fontWeight: 700 }}>確定要停課？</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
            {fmtDate(localDateOf(s.startAt, tz))} {localTimeOf(s.startAt, tz)} · {s.course} · {s.coach.name}。
            {live > 0 ? `${live} 位已預約的會員會被取消，點數／堂數自動退回。` : '目前沒有人預約。'}停課後無法復原。
          </span>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 14 }}>請輸入「<b>{STOP_PHRASE}</b>」</span>
            <input autoFocus autoComplete="off" placeholder={STOP_PHRASE} value={stopTyped} onChange={(e) => setStopTyped(e.target.value)} disabled={!!busyId}
              style={{ height: 50, padding: '0 18px', borderRadius: 999, border: `1px solid ${ok ? 'var(--danger)' : 'var(--line)'}`, background: 'var(--card)', outline: 'none', fontSize: 16 }} />
          </label>
          <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
            <button type="button" className="press" onClick={() => setStopId(null)} disabled={!!busyId} style={{ flex: 1, height: 54, borderRadius: '999px 8px 8px 999px', background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>保留課程</button>
            <button type="submit" className="press" disabled={!!busyId || !ok} style={{ flex: 1, height: 54, borderRadius: '8px 999px 999px 8px', background: 'var(--danger)', color: 'var(--bg)', fontWeight: 500, opacity: ok ? 1 : 0.4 }}>
              {busyId === s.id ? '停課中…' : '確定停課'}
            </button>
          </div>
        </form>
      </div>
    );
  }
}
