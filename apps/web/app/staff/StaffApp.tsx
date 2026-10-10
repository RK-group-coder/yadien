'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, type BranchInfo } from '../member/api';
import { errorMessage } from '../member/errors';
import { addDaysTo, fmtDate, localDateOf, localTimeOf, money } from '../member/format';
import { IconBack, IconChevron, IconClass, IconCoffee, IconContract, IconSearch } from '../member/icons';
import { createStaffApi, type CounterOrder, type DaySession, type RosterRow, type StaffMe } from './staffApi';
import StaffContracts from './StaffContracts';

/** 店內頁：櫃台用的今日課程（報到核銷、停課）、取餐訂單（製作完成、已取餐）與合約設定（會員規章、各方案合約）。 */
export interface StaffAppProps { apiUrl: string; tenantId: string; branchId: string; staffId: string }

type Tab = 'sessions' | 'orders' | 'contracts';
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
  const [tab, setTab] = useState<Tab>('sessions');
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
  return (
    <main className="staff-app">
      <header className="staff-header">
        <span className="hud-deco" aria-hidden="true"><span className="brand-mark staff-watermark" /></span>
        <div className="staff-header-brand">
          <span className="brand-mark staff-logo" role="img" aria-label="Athens Fitness" />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span className="hud-brand">ATHENS FITNESS · 店內</span>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{branch?.name ?? ''}</span>
          </span>
        </div>
        <div className="staff-header-stats">
          <span className="staff-stat"><span className="serif">{sessions ? toCheckIn : '–'}</span>待報到</span>
          <span className="staff-stat"><span className="serif">{orders ? pendingOrders : '–'}</span>待取餐</span>
          <span className="staff-stat staff-clock"><span className="serif">{localTimeOf(now, tz)}</span>{fmtDate(today).replace(/ /g, '')}</span>
        </div>
        <div className="staff-header-user">
          <span className="staff-user-name">{me?.name ?? ''}</span>
          {me && <span className="hud-tier"><span aria-hidden="true" className="hud-tier-gem" />{me.role.name}</span>}
        </div>
      </header>

      <div className="staff-toolbar">
        <nav className="staff-tabs" role="tablist" aria-label="店內功能">
          <button role="tab" aria-selected={tab === 'sessions'} className={`press staff-tab${tab === 'sessions' ? ' on' : ''}`} onClick={() => setTab('sessions')}>
            <IconClass size={18} /> 課程報到 {sessions && toCheckIn > 0 && <b>{toCheckIn}</b>}
          </button>
          <button role="tab" aria-selected={tab === 'orders'} className={`press staff-tab${tab === 'orders' ? ' on' : ''}`} onClick={() => setTab('orders')}>
            <IconCoffee size={18} /> 取餐訂單 {orders && pendingOrders > 0 && <b>{pendingOrders}</b>}
          </button>
          <button role="tab" aria-selected={tab === 'contracts'} className={`press staff-tab${tab === 'contracts' ? ' on' : ''}`} onClick={() => setTab('contracts')}>
            <IconContract size={18} /> 合約設定
          </button>
        </nav>
        {tab !== 'contracts' && <>
        <div className="staff-day" role="group" aria-label="日期">
          <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(day, -1))} aria-label="前一天"><IconBack size={18} /></button>
          <button className="press staff-day-label" onClick={() => setDate(null)} aria-label="回到今天">{day === today ? '今天' : fmtDate(day)}</button>
          <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(day, 1))} aria-label="後一天"><IconChevron size={18} /></button>
        </div>
        <label className="staff-search">
          <IconSearch size={18} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
          <span className="sr-only">搜尋</span>
          <input type="search" placeholder={tab === 'orders' ? '取餐號、會員姓名或電話' : '會員姓名、電話、課程或教練'} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="press staff-refresh" onClick={() => void refresh()}>
          重新整理{ago !== null && <span className="muted">{ago < 5 ? '剛剛' : `${ago} 秒前`}</span>}
        </button>
        </>}
      </div>

      {tab === 'sessions' && renderSessions()}
      {tab === 'orders' && renderOrders()}
      {tab === 'contracts' && <StaffContracts api={api} tz={tz} flash={flash} />}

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
