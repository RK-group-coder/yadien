'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  ApiError, createApi, type BookingRow, type BranchInfo, type Category, type CoachRow, type CoachType, type MyBookings,
  type SessionRow, type Summary,
} from './api';
import { errorMessage } from './errors';
import {
  addDaysTo, coachTypeLabel, dayOf, daysInMonth, fmtDate, localDateOf, localTimeOf, monthOf, monthStart, priceLabel, weekdayLabel, weekdayOf,
} from './format';
import { choosePayment, groupSlots, paidBadge, sessionDisabled, uuid } from './logic';
import { load, save, THEME_KEY } from './storage';
import {
  IconArrow, IconBack, IconCalendar, IconCalendarCheck, IconCheck, IconChevron, IconClass, IconCoffee, IconClock, IconGroup, IconHeart, IconHome,
  IconMenu, IconMic, IconPerson, IconPin, IconSearch, IconSettings, IconTicket,
} from './icons';

export interface MemberAppProps { apiUrl: string; tenantId: string; branchId: string; memberId: string }

type Screen = 'home' | 'method' | 'date' | 'time' | 'coach' | 'done' | 'mine' | 'fav' | 'settings';
type Mode = 'time' | 'coach';
interface FavCoach { id: string; name: string; type: CoachType }
interface Toast { msg: string; error: boolean; id: number }

const NAV_SCREENS: Screen[] = ['home', 'coach', 'fav', 'settings'];
const NAV_LABELS = ['首頁', '搜尋', '收藏', '設定'];
const HOME_TABS = ['推薦', '熱門', '我', '已收藏'];
const SLIDE_DONE = 96;

export default function MemberApp(props: MemberAppProps) {
  const api = useMemo(() => createApi(props), [props.apiUrl, props.tenantId, props.branchId, props.memberId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- navigation ----------
  const [screen, setScreen] = useState<Screen>('home');
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [history, setHistory] = useState<Screen[]>([]);
  const [screenKey, setScreenKey] = useState(0);

  // ---------- flow ----------
  const [mode, setMode] = useState<Mode>('time');
  const [date, setDate] = useState<string | null>(null);
  const [monthOffset, setMonthOffset] = useState(0);
  const [slot, setSlot] = useState<string | null>(null);
  const [cat, setCat] = useState<string>('all');
  const [coachId, setCoachId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [homeQuery, setHomeQuery] = useState('');
  const [slider, setSlider] = useState(0);
  const [busy, setBusy] = useState(false);
  const [homeTab, setHomeTab] = useState(0);
  const [lastBooked, setLastBooked] = useState<{ session: SessionRow; payLabel: string } | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const idemKeys = useRef<Record<string, string>>({});

  // ---------- data ----------
  const [branch, setBranch] = useState<BranchInfo | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [coaches, setCoaches] = useState<CoachRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [bookings, setBookings] = useState<MyBookings | null>(null);
  const [days, setDays] = useState<Record<string, SessionRow[] | 'loading' | 'error'>>({});

  // ---------- preferences ----------
  const favKey = `athens.favs.${props.tenantId}`;
  const [favs, setFavs] = useState<FavCoach[]>([]);
  const [themeOverride, setThemeOverride] = useState<'light' | 'dark' | null>(null);
  const [systemDark, setSystemDark] = useState(false);
  const [remind, setRemind] = useState(true);

  useEffect(() => {
    setFavs(load<FavCoach[]>(favKey, []));
    setThemeOverride(load<'light' | 'dark' | null>(THEME_KEY, null));
    setRemind(load<boolean>('athens.remind', true));
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    setSystemDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [favKey]);

  useEffect(() => {
    const el = document.documentElement;
    if (themeOverride) el.dataset.theme = themeOverride;
    else delete el.dataset.theme;
  }, [themeOverride]);
  const isDark = themeOverride ? themeOverride === 'dark' : systemDark;

  // ---------- toasts ----------
  const flash = useCallback((msg: string, error = false) => setToast({ msg, error, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 3600 : 2400);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------- loading ----------
  const refreshMine = useCallback(async () => {
    const [s, b] = await Promise.allSettled([api.summary(), api.bookings()]);
    if (s.status === 'fulfilled') setSummary(s.value);
    if (b.status === 'fulfilled') setBookings(b.value);
    const failed = [s, b].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) flash(errorMessage(failed.reason), true);
  }, [api, flash]);

  const refreshSessions = useCallback(async () => {
    try {
      setSessions(await api.sessions());
    } catch (e) {
      setSessions((prev) => prev ?? []);
      flash(errorMessage(e), true);
    }
  }, [api, flash]);

  const loadDay = useCallback(
    async (d: string) => {
      setDays((prev) => (Array.isArray(prev[d]) ? prev : { ...prev, [d]: 'loading' }));
      try {
        const rows = await api.sessions(d);
        setDays((prev) => ({ ...prev, [d]: rows }));
      } catch (e) {
        setDays((prev) => ({ ...prev, [d]: 'error' }));
        flash(errorMessage(e), true);
      }
    },
    [api, flash],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const b = await api.branch();
        if (!alive) return;
        setBranch(b);
      } catch (e) {
        if (alive) setFatal(errorMessage(e));
        return;
      }
      const [c, k] = await Promise.allSettled([api.categories(), api.coaches()]);
      if (!alive) return;
      if (c.status === 'fulfilled') setCategories(c.value);
      if (k.status === 'fulfilled') setCoaches(k.value);
      await Promise.all([refreshSessions(), refreshMine()]);
    })();
    return () => {
      alive = false;
    };
  }, [api, refreshMine, refreshSessions]);

  // ---------- derived ----------
  const tz = branch?.timezone ?? 'Asia/Taipei';
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const today = localDateOf(now, tz);
  const windowEnd = addDaysTo(today, branch?.bookingOpenDays ?? 7);
  const bookedIds = useMemo(() => new Set((bookings?.upcoming ?? []).map((b) => b.session.id)), [bookings]);
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? '';
  const coachById = (id: string) => coaches.find((c) => c.id === id);
  const upcomingCount = bookings?.upcoming.length ?? summary?.upcomingBookings ?? 0;

  // ---------- navigation helpers ----------
  const resetSlider = () => setSlider(0);
  function go(next: Screen, hist?: Screen[]) {
    setHistory(hist ?? [...history, screen]);
    setScreen(next);
    setDir('fwd');
    setScreenKey((k) => k + 1);
    resetSlider();
  }
  function jump(next: Screen, d: 'fwd' | 'back', hist: Screen[]) {
    setHistory(hist);
    setScreen(next);
    setDir(d);
    setScreenKey((k) => k + 1);
    resetSlider();
  }
  function back() {
    const h = [...history];
    const prev = h.pop() ?? 'home';
    jump(prev, 'back', h);
  }
  const goHome = () => jump('home', 'back', []);

  function startByTime() {
    setMode('time');
    setDate(null);
    setSlot(null);
    setSessionId(null);
    setMonthOffset(0);
    go('date');
  }
  function startByCoach(q = '', presetCoach: string | null = null, hist?: Screen[]) {
    setMode('coach');
    setDate(null);
    setSlot(null);
    setSessionId(null);
    setQuery(q);
    setCoachId(presetCoach);
    if (presetCoach) {
      const c = coachById(presetCoach);
      setCat(c && cat !== 'all' && !c.categoryIds.includes(cat) ? 'all' : cat);
    }
    go('coach', hist);
  }
  function openSession(s: SessionRow) {
    const d = localDateOf(s.startAt, tz);
    setMode('time');
    setDate(d);
    setSlot(localTimeOf(s.startAt, tz));
    setSessionId(s.id);
    setCoachId(s.coach.id);
    setCat('all');
    setQuery('');
    void loadDay(d);
    go('coach', ['home']);
  }
  function pickTimeForCoach() {
    setMonthOffset(0);
    go('date');
  }
  function navPick(i: number) {
    if (i === 0) goHome();
    else if (i === 1) startByCoach('', null, ['home']);
    else jump(NAV_SCREENS[i], 'fwd', ['home']);
  }
  const goMine = () => (screen === 'done' ? jump('mine', 'fwd', ['home']) : go('mine'));

  // keep the selected date's sessions fresh when entering the time / coach screens
  useEffect(() => {
    if (date && (screen === 'time' || screen === 'coach')) void loadDay(date);
  }, [date, screen, loadDay]);

  // ---------- coach / session selection ----------
  const daySessions = date && Array.isArray(days[date]) ? (days[date] as SessionRow[]) : null;
  const hasTime = !!date && !!slot;
  const q = query.trim().toLowerCase();
  const slotSessions = useMemo(() => {
    if (!hasTime || !daySessions) return [];
    return daySessions
      .filter((s) => localTimeOf(s.startAt, tz) === slot)
      .filter((s) => cat === 'all' || s.categoryId === cat)
      .filter((s) => !q || s.coach.name.toLowerCase().includes(q) || s.course.toLowerCase().includes(q));
  }, [hasTime, daySessions, slot, tz, cat, q]);
  const visibleCoaches = useMemo(
    () => coaches.filter((c) => (cat === 'all' || c.categoryIds.includes(cat)) && (!q || c.name.toLowerCase().includes(q))),
    [coaches, cat, q],
  );
  const selSession: SessionRow | null = hasTime
    ? slotSessions.find((s) => s.id === sessionId) ??
      slotSessions.find((s) => s.coach.id === coachId && !sessionDisabled(s, bookedIds)) ??
      slotSessions.find((s) => !sessionDisabled(s, bookedIds)) ??
      slotSessions[0] ??
      null
    : null;
  const selCoach: { id: string; name: string; type: CoachType } | null = hasTime
    ? selSession?.coach ?? null
    : visibleCoaches.find((c) => c.id === coachId) ?? visibleCoaches[0] ?? null;
  const payment = selSession ? choosePayment(selSession, summary, tz) : null;
  const selDisabledReason = !selSession
    ? null
    : bookedIds.has(selSession.id)
      ? '你已預約這堂課'
      : selSession.seatsLeft <= 0
        ? '這堂課已額滿'
        : !selSession.bookingOpen
          ? '尚未開放預約'
          : payment?.reason ?? null;
  const cantBook = busy || !selSession || !!selDisabledReason || !payment?.pay;

  // ---------- favourites ----------
  const isFav = (id?: string) => !!id && favs.some((f) => f.id === id);
  function toggleFav() {
    if (!selCoach) return;
    const next = isFav(selCoach.id) ? favs.filter((f) => f.id !== selCoach.id) : [...favs, { id: selCoach.id, name: selCoach.name, type: selCoach.type }];
    flash(isFav(selCoach.id) ? '已取消收藏' : `已收藏 ${selCoach.name}`);
    setFavs(next);
    save(favKey, next);
  }

  // ---------- booking ----------
  async function book() {
    if (cantBook || !selSession || !payment?.pay) return;
    const s = selSession;
    // One key per intent to book this session: retries after a network failure reuse it,
    // so the server charges at most once even if the first request did go through.
    const key = (idemKeys.current[s.id] ??= uuid());
    setBusy(true);
    try {
      await api.book(s.id, payment.pay, key);
      delete idemKeys.current[s.id];
      setLastBooked({ session: s, payLabel: payment.label });
      jump('done', 'fwd', []);
      void refreshMine();
      void refreshSessions();
      if (date) void loadDay(date);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'NETWORK')) delete idemKeys.current[s.id];
      flash(errorMessage(e), true);
      setSlider(0);
      if (e instanceof ApiError && ['SESSION_FULL', 'SESSION_CANCELLED', 'SESSION_NOT_FOUND', 'ALREADY_BOOKED', 'BOOKING_NOT_OPEN', 'SESSION_STARTED'].includes(e.code)) {
        if (date) void loadDay(date);
        void refreshSessions();
        void refreshMine();
      }
      if (e instanceof ApiError && ['QUOTA_EXHAUSTED', 'INSUFFICIENT_CREDIT', 'MEMBERSHIP_UNPAID'].includes(e.code)) void refreshMine();
    } finally {
      setBusy(false);
    }
  }

  async function doCancel() {
    const b = bookings?.upcoming.find((x) => x.id === cancelId);
    if (!b || cancelBusy) return;
    setCancelBusy(true);
    try {
      await api.cancel(b.id);
      setCancelId(null);
      flash(b.paymentSource === 'WALLET' ? '已取消預約，點數已退回' : '已取消預約，堂數已退回');
    } catch (e) {
      setCancelId(null);
      flash(errorMessage(e, { cancelDeadlineHours: branch?.cancelDeadlineHours }), true);
    } finally {
      setCancelBusy(false);
      void refreshMine();
      void refreshSessions();
    }
  }

  // ---------- theme ----------
  function toggleDark() {
    const next = isDark ? 'light' : 'dark';
    setThemeOverride(next);
    save(THEME_KEY, next);
  }
  function followSystem() {
    setThemeOverride(null);
    save(THEME_KEY, null);
  }

  // ================= render =================
  if (fatal) {
    return (
      <div className="app">
        <div className="screen" style={{ justifyContent: 'center', padding: 28 }}>
          <div className="empty">
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>無法開啟會員頁面</span>
            <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>{fatal}</span>
            <button className="press primary-btn" style={{ height: 52, padding: '0 26px', marginTop: 8, fontSize: 15 }} onClick={() => window.location.reload()}>
              重新整理
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cls = `screen${dir === 'back' ? ' back' : ''}`;
  const showNav = ['home', 'mine', 'fav', 'settings'].includes(screen);
  const toastBottom = showNav ? 104 : screen === 'coach' ? 150 : 28;

  return (
    <div className="app">
      {screen === 'home' && renderHome()}
      {screen === 'method' && renderMethod()}
      {screen === 'date' && renderDate()}
      {screen === 'time' && renderTime()}
      {screen === 'coach' && renderCoach()}
      {screen === 'done' && renderDone()}
      {screen === 'mine' && renderMine()}
      {screen === 'fav' && renderFav()}
      {screen === 'settings' && renderSettings()}
      {showNav && renderNav()}
      {cancelId && renderCancelSheet()}
      <div aria-live="polite" role="status" className="sr-only">{toast?.msg}</div>
      {toast && (
        <div key={toast.id} className={`toast sheet${toast.error ? ' error' : ''}`} style={{ bottom: toastBottom }} aria-hidden="true">
          {toast.msg}
        </div>
      )}
    </div>
  );

  // ---------- home ----------
  function renderHome() {
    const ms = summary?.memberships[0];
    const featured = homeFeatured();
    return (
      <div key={screenKey} className={cls}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 6px 24px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 12, letterSpacing: '.28em' }} className="muted">ATHENS FITNESS</span>
            <span className="serif" style={{ fontSize: 26, fontWeight: 700 }}>{branch?.tenantName ?? '雅典健身'}</span>
          </div>
          <button className="press icon-btn" aria-label="設定" onClick={() => jump('settings', 'fwd', ['home'])}>
            <IconMenu />
          </button>
        </header>

        <nav aria-label="分類" style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', margin: '8px 20px 0', padding: 4, borderRadius: 999, background: 'var(--card)' }}>
          <div className="ind" style={{ position: 'absolute', top: 4, left: 4, height: 40, width: 'calc((100% - 8px) / 4)', borderRadius: 999, background: 'var(--accent)', transform: `translateX(calc(${homeTab} * 100%))` }} />
          {HOME_TABS.map((label, i) => (
            <button
              key={label}
              className="press"
              aria-pressed={i === homeTab}
              onClick={() => setHomeTab(i)}
              style={{ position: 'relative', height: 40, borderRadius: 999, fontSize: 14, fontWeight: 500, color: i === homeTab ? 'var(--onAccent)' : 'var(--muted)', transition: 'color .3s' }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="scroll stagger" style={{ flex: 1, minHeight: 0, padding: '16px 0 190px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <form
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 20px' }}
            onSubmit={(e) => {
              e.preventDefault();
              startByCoach(homeQuery);
            }}
          >
            <label style={{ flex: 1, height: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '0 8px 0 18px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--bg)' }}>
              <IconSearch size={20} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
              <span className="sr-only">搜尋課程或教練</span>
              <input type="search" enterKeyHint="search" placeholder="搜尋課程或教練" value={homeQuery} onChange={(e) => setHomeQuery(e.target.value)} style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', outline: 'none', fontSize: 15 }} />
              <span aria-hidden="true" style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)' }}><IconMic /></span>
            </label>
            <button type="button" className="press" onClick={() => go('fav')} aria-label="我的收藏" style={{ width: 52, height: 52, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--soft)', color: 'var(--accentDeep)', flex: '0 0 auto' }}>
              <IconHeart />
            </button>
          </form>

          {renderMembershipCard(ms)}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '0 24px' }}>
              <h2 className="serif" style={{ fontSize: 19, fontWeight: 700 }}>{featured.title}</h2>
              {featured.items.length > 1 && <span className="muted" style={{ fontSize: 13 }}>左右滑動</span>}
            </div>
            {sessions === null ? (
              <div style={{ display: 'flex', gap: 10, padding: '0 20px' }}>
                {[220, 160, 130].map((w) => <div key={w} className="skeleton" style={{ flex: `0 0 ${w}px`, height: 168, borderRadius: 24 }} />)}
              </div>
            ) : featured.items.length === 0 ? (
              <div style={{ margin: '0 20px', padding: '22px 20px', borderRadius: 24, background: 'var(--card)', fontSize: 14, lineHeight: 1.6 }} className="muted">
                {featured.empty}
              </div>
            ) : (
              <div className="hscroll" style={{ display: 'flex', gap: 10, padding: '0 20px' }}>
                {featured.items.map((it, i) => {
                  const tone = i % 3;
                  const bg = tone === 0 ? 'var(--hero)' : tone === 1 ? 'var(--accent)' : 'var(--soft)';
                  const fg = tone === 0 ? 'var(--onHero)' : tone === 1 ? 'var(--onAccent)' : 'var(--text)';
                  return (
                    <button key={it.key} className="press snap" onClick={it.onClick} style={{ flex: `0 0 ${i === 0 ? 220 : i === 1 ? 160 : 140}px`, height: 168, borderRadius: 24, background: bg, color: fg, position: 'relative', overflow: 'hidden', textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: 16 }}>
                      <span className="breathe" aria-hidden="true" style={{ position: 'absolute', right: -24, top: -24, width: 120, height: 120, borderRadius: '50%', border: `1px solid ${tone === 2 ? 'var(--line)' : 'var(--ringSoft)'}` }} />
                      <span aria-hidden="true" style={{ position: 'absolute', right: 14, top: 14, fontSize: 12, letterSpacing: '.14em', opacity: 0.7, maxWidth: '70%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.en}</span>
                      {it.badge && <span style={{ position: 'absolute', left: 14, top: 12, fontSize: 11, padding: '4px 10px', borderRadius: 999, background: 'rgba(247,244,237,.18)' }}>{it.badge}</span>}
                      <span className="serif" style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3 }}>{it.name}</span>
                      <span style={{ fontSize: 12, opacity: 0.85, marginTop: 4 }}>{it.meta}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ height: 1, background: 'var(--line)', margin: '0 24px', opacity: 0.6 }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '0 20px' }}>
            <EntryRow radius="28px 28px 8px 8px" icon={<IconPerson />} title="立即預約" sub="依教練或依時間挑選課程" onClick={() => go('method')} />
            <EntryRow radius="8px" icon={<IconGroup />} title="團課預約" sub="從日期與時段找團課" onClick={startByTime} />
            <EntryRow
              radius="8px 8px 28px 28px"
              icon={<IconCalendarCheck size={22} />}
              title="我的預約"
              sub={upcomingCount > 0 ? `${upcomingCount} 堂課即將到來` : '查看或取消已預約的課程'}
              badge={upcomingCount || undefined}
              onClick={goMine}
            />
          </div>
        </div>

        <button className="press" onClick={() => flash('館內點餐將在第二階段開放')} aria-label="館內點餐" style={{ position: 'absolute', left: 20, bottom: 104, width: 64, height: 64, borderRadius: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent)', color: 'var(--onAccent)', boxShadow: '0 10px 24px var(--shadow)', zIndex: 5 }}>
          <IconCoffee />
        </button>
      </div>
    );
  }

  function homeFeatured() {
    const list = sessions ?? [];
    const meta = (s: SessionRow) => `${weekdayLabel(localDateOf(s.startAt, tz))} ${localTimeOf(s.startAt, tz)} · ${s.coach.name}`;
    const toItem = (s: SessionRow) => ({
      key: s.id,
      name: s.course,
      en: s.category.code,
      meta: meta(s),
      badge: bookedIds.has(s.id) ? '已預約' : s.seatsLeft <= 0 ? '已額滿' : !s.bookingOpen ? '尚未開放' : s.seatsLeft <= 3 ? `剩 ${s.seatsLeft} 位` : '',
      onClick: () => openSession(s),
    });
    const inWeek = list.filter((s) => localDateOf(s.startAt, tz) <= addDaysTo(today, 7));
    if (homeTab === 1) {
      const hot = [...inWeek].filter((s) => s.bookedCount > 0).sort((a, b) => b.bookedCount / b.capacity - a.bookedCount / a.capacity).slice(0, 6);
      return { title: '熱門課程', items: hot.map(toItem), empty: '這週還沒有熱門課程，搶先預約吧。' };
    }
    if (homeTab === 2) {
      const mine = (bookings?.upcoming ?? []).slice(0, 6).map((b) => ({
        key: b.id,
        name: b.session.course,
        en: b.session.category.code,
        meta: `${fmtDateShortOf(b.session.startAt)} ${localTimeOf(b.session.startAt, tz)} · ${b.session.coach.name}`,
        badge: '',
        onClick: goMine,
      }));
      return { title: '我的課程', items: mine, empty: '還沒有預約，挑一堂課開始這週的訓練。' };
    }
    if (homeTab === 3) {
      const ids = new Set(favs.map((f) => f.id));
      const fav = inWeek.filter((s) => ids.has(s.coach.id) && s.seatsLeft > 0).slice(0, 6);
      return { title: '收藏教練的課', items: fav.map(toItem), empty: favs.length ? '收藏的教練這週沒有開放的課。' : '還沒有收藏的教練。在教練頁點愛心就會出現在這裡。' };
    }
    // 推薦: soonest open sessions with seats, one per course+day
    const seen = new Set<string>();
    const pick: SessionRow[] = [];
    for (const s of inWeek) {
      const k = `${s.courseId}|${localDateOf(s.startAt, tz)}`;
      if (seen.has(k) || s.seatsLeft <= 0 || !s.bookingOpen || bookedIds.has(s.id)) continue;
      seen.add(k);
      pick.push(s);
      if (pick.length >= 6) break;
    }
    return { title: '本週精選課程', items: pick.map(toItem), empty: '這週目前沒有開放預約的課程。' };
  }

  function fmtDateShortOf(at: string) {
    const d = localDateOf(at, tz);
    return `${monthOf(d)}/${dayOf(d)}`;
  }

  function renderMembershipCard(ms: Summary['memberships'][number] | undefined) {
    if (!summary) return <div className="skeleton" style={{ margin: '0 20px', height: 152, borderRadius: 28 }} aria-label="讀取會員方案中" />;
    const wallets = summary.wallets;
    return (
      <section aria-label="我的方案" style={{ margin: '0 20px', padding: '20px 22px', borderRadius: 28, background: 'var(--hero)', color: 'var(--onHero)', position: 'relative', overflow: 'hidden' }}>
        <div className="shimmer" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 12, letterSpacing: '.2em', opacity: 0.75 }}>MEMBERSHIP{summary.member ? ` · ${summary.member.name}` : ''}</span>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>
              {ms ? `${ms.planName}${ms.contractMonths ? '' : ''}` : wallets.length ? '點數會員' : '尚無有效方案'}
            </span>
          </div>
          {ms && <span style={{ fontSize: 12, padding: '6px 12px', borderRadius: 999, background: 'rgba(247,244,237,.16)', whiteSpace: 'nowrap' }}>{paidBadge(ms.paidThrough, today)}</span>}
        </div>
        {ms && ms.quotas.length > 0 && (
          <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 18 }}>
            {ms.quotas.slice(0, 2).map((q) => (
              <div key={q.source + q.categoryId} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 12, opacity: 0.75 }}>{q.source === 'base' ? q.category.name : q.label} · 本月剩餘</span>
                {q.perMonth === null ? (
                  <span className="serif" style={{ fontSize: 30, fontWeight: 700 }}>不限<span style={{ fontSize: 15, opacity: 0.7 }}> 堂數</span></span>
                ) : (
                  <span className="serif" style={{ fontSize: 30, fontWeight: 700 }}>{q.remaining}<span style={{ fontSize: 15, opacity: 0.7 }}> / {q.perMonth} 堂</span></span>
                )}
              </div>
            ))}
          </div>
        )}
        {!ms && wallets.length === 0 && (
          <p style={{ position: 'relative', margin: '12px 0 0', fontSize: 14, opacity: 0.85, lineHeight: 1.6 }}>目前沒有月費方案或點數，請洽櫃台購買。</p>
        )}
        {wallets.length > 0 && (
          <div style={{ position: 'relative', marginTop: ms ? 14 : 18, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {wallets.map((w) => (
              <span key={w.id} style={{ fontSize: 12, padding: '5px 10px', borderRadius: 999, border: '1px solid rgba(247,244,237,.35)' }}>
                {w.name} {w.balance} 點 · 至 {fmtDateShortOf(w.expiresAt)}
              </span>
            ))}
          </div>
        )}
      </section>
    );
  }

  // ---------- method ----------
  function renderMethod() {
    return (
      <div key={screenKey} className={cls} style={{ padding: '0 20px' }}>
        <div className="topbar"><BackBtn onClick={back} /></div>
        <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '24px 4px 0' }}>
          <span className="muted" style={{ fontSize: 13, letterSpacing: '.24em' }}>STEP 1</span>
          <h1 className="serif" style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.3 }}>你想怎麼預約？</h1>
          <p className="muted" style={{ margin: '0 0 18px', fontSize: 15, lineHeight: 1.6 }}>已經有喜歡的教練就從教練開始，只想排進行程就從時間開始。</p>
          <MethodCard radius="28px 28px 8px 8px" icon={<IconPerson size={26} />} title="依據教練" sub="先選教練，再挑他有排班的時段" onClick={() => startByCoach()} />
          <MethodCard radius="8px 8px 28px 28px" icon={<IconClock size={26} />} title="依據時間" sub="先選日期與時段，只顯示有空的教練" onClick={startByTime} />
        </div>
      </div>
    );
  }

  // ---------- date ----------
  function renderDate() {
    const lastMonthOffset = monthStart(windowEnd) === monthStart(today) ? 0 : 1;
    const first = monthStart(today, monthOffset);
    const lead = weekdayOf(first);
    const dim = daysInMonth(first);
    const coachFilter = mode === 'coach' ? selCoach?.id ?? coachId : null;
    const withSessions = new Set(
      (sessions ?? []).filter((s) => !coachFilter || s.coach.id === coachFilter).map((s) => localDateOf(s.startAt, tz)),
    );
    const cells: ReactNode[] = [];
    for (let i = 0; i < lead; i++) cells.push(<span key={`b${i}`} aria-hidden="true" />);
    for (let d = 1; d <= dim; d++) {
      const key = first.slice(0, 8) + String(d).padStart(2, '0');
      const inWindow = key >= today && key <= windowEnd;
      const has = withSessions.has(key);
      const ok = inWindow && has;
      const sel = key === date;
      const isToday = key === today;
      cells.push(
        <button
          key={key}
          className={`press${sel ? ' chip-on' : ''}`}
          disabled={!ok}
          aria-pressed={sel}
          aria-label={`${fmtDate(key)}${!inWindow ? '，不在可預約期間' : !has ? '，沒有課程' : ''}`}
          onClick={() => {
            setDate(key);
            setSlot(null);
            setSessionId(null);
          }}
          style={{
            height: 42, borderRadius: '50%', fontSize: 15, fontWeight: sel || isToday ? 700 : 400, position: 'relative',
            background: sel ? 'var(--accent)' : 'transparent', color: sel ? 'var(--onAccent)' : 'var(--text)', opacity: ok ? 1 : 0.32,
            boxShadow: isToday && !sel ? 'inset 0 0 0 1px var(--line)' : 'none',
          }}
        >
          {d}
          {ok && !sel && <span aria-hidden="true" style={{ position: 'absolute', left: '50%', bottom: 5, width: 4, height: 4, marginLeft: -2, borderRadius: 2, background: 'var(--accent)' }} />}
        </button>,
      );
    }
    const coachName = mode === 'coach' && selCoach ? selCoach.name : null;
    return (
      <div key={screenKey} className={cls} style={{ padding: '0 20px 28px' }}>
        <div className="topbar">
          <BackBtn onClick={back} />
          <span className="muted" style={{ fontSize: 13 }}>{mode === 'coach' ? coachName ?? '' : 'STEP 2 / 4'}</span>
        </div>
        <div className="stagger scroll" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 4px 16px' }}>
          <h1 className="serif" style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.3 }}>想要訓練的日期</h1>
          <p className="muted" style={{ margin: '0 0 8px', fontSize: 14 }}>
            開放預約今天起 {branch?.bookingOpenDays ?? 7} 天內的課程{coachName ? `，只顯示${coachName}有課的日期` : ''}
          </p>
          <div style={{ padding: '18px 16px 14px', borderRadius: 28, background: 'var(--card)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 6px 12px' }}>
              <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>{first.slice(0, 4)} 年 {monthOf(first)} 月</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="press" aria-label="上個月" disabled={monthOffset === 0} onClick={() => setMonthOffset(0)} style={{ width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: monthOffset === 0 ? 0.3 : 1 }}><IconBack size={18} /></button>
                <button className="press" aria-label="下個月" disabled={monthOffset >= lastMonthOffset} onClick={() => setMonthOffset(1)} style={{ width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: monthOffset >= lastMonthOffset ? 0.3 : 1 }}><IconChevron size={18} /></button>
              </div>
            </div>
            <div aria-hidden="true" className="muted" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, textAlign: 'center', fontSize: 12, paddingBottom: 6 }}>
              {'日一二三四五六'.split('').map((d) => <span key={d}>{d}</span>)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>{cells}</div>
          </div>
          {sessions !== null && withSessions.size === 0 && (
            <p className="muted" style={{ fontSize: 14, margin: '6px 4px 0' }}>目前沒有可預約的課程。</p>
          )}
        </div>
        <button className="press primary-btn" disabled={!date} onClick={() => date && go('time')}>
          下一步 <IconArrow />
        </button>
      </div>
    );
  }

  // ---------- time ----------
  function renderTime() {
    const state = date ? days[date] : undefined;
    const coachFilter = mode === 'coach' ? selCoach?.id ?? coachId : null;
    const list = Array.isArray(state) ? state.filter((s) => !coachFilter || s.coach.id === coachFilter) : [];
    const groups = groupSlots(list, tz, bookedIds);
    const selSlot = groups.flatMap((g) => g.slots).find((s) => s.time === slot);
    const canNext = !!selSlot && !selSlot.full && !selSlot.notOpen && !selSlot.booked;
    return (
      <div key={screenKey} className={cls} style={{ padding: '0 20px 28px' }}>
        <div className="topbar">
          <BackBtn onClick={back} />
          <span className="muted" style={{ fontSize: 13 }}>{mode === 'coach' ? selCoach?.name ?? '' : 'STEP 3 / 4'}</span>
        </div>
        <div className="scroll stagger" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 4px 16px' }}>
          <span style={{ fontSize: 14, color: 'var(--accentDeep)', fontWeight: 500 }}>{date ? fmtDate(date) : ''}</span>
          <h1 className="serif" style={{ margin: '0 0 8px', fontSize: 30, fontWeight: 700, lineHeight: 1.3 }}>想要運動的時段</h1>
          {(state === undefined || state === 'loading') && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }} aria-label="讀取時段中">
              {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 64, borderRadius: 20 }} />)}
            </div>
          )}
          {state === 'error' && (
            <div className="empty">
              <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>讀取時段失敗</span>
              <button className="press" onClick={() => date && loadDay(date)} style={{ height: 44, padding: '0 20px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>再試一次</button>
            </div>
          )}
          {Array.isArray(state) && groups.length === 0 && (
            <div className="empty" style={{ marginTop: 12 }}>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>這天沒有可預約的時段</span>
              <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>換一天試試看。</span>
              <button className="press" onClick={back} style={{ marginTop: 6, height: 48, padding: '0 22px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>換個日期</button>
            </div>
          )}
          {groups.map((g) => (
            <div key={g.label} style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
              <span className="muted" style={{ fontSize: 13, letterSpacing: '.14em' }}>{g.label}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {g.slots.map((s) => {
                  const sel = s.time === slot;
                  const disabled = s.full || s.notOpen || s.booked;
                  const note = s.booked ? '已預約' : s.full ? '已額滿' : s.notOpen ? '尚未開放' : sel ? '已選擇' : s.seatsLeft <= 3 ? `剩 ${s.seatsLeft} 位` : '有名額';
                  return (
                    <button
                      key={s.time}
                      className={`press${sel ? ' chip-on' : ''}`}
                      disabled={disabled}
                      aria-pressed={sel}
                      aria-label={`${s.time}，${note}`}
                      onClick={() => {
                        setSlot(s.time);
                        setSessionId(null);
                      }}
                      style={{ height: 64, borderRadius: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, background: sel ? 'var(--accent)' : 'var(--card)', color: sel ? 'var(--onAccent)' : 'var(--text)', opacity: disabled ? 0.4 : 1, border: `1px solid ${sel ? 'var(--accent)' : 'var(--lineSoft)'}` }}
                    >
                      <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{s.time}</span>
                      <span style={{ fontSize: 12, opacity: 0.85 }}>{note}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <button
          className="press primary-btn"
          disabled={!canNext}
          onClick={() => {
            if (!canNext) return;
            if (mode === 'coach') {
              // return to the coach screen we came from
              const h = [...history];
              while (h.length && h[h.length - 1] !== 'coach') h.pop();
              h.pop();
              jump('coach', 'back', h);
            } else go('coach');
          }}
        >
          下一步 <IconArrow />
        </button>
      </div>
    );
  }

  // ---------- coach / confirm ----------
  function renderCoach() {
    const catTabs = [{ id: 'all', name: '全部' }, ...categories];
    const coachTags = selCoach ? (coachById(selCoach.id)?.categoryIds ?? []).map(catName).filter(Boolean) : [];
    const dayLoading = hasTime && !daySessions;
    const whenLabel = hasTime && date ? `${fmtDate(date)} ${slot}` : '尚未選擇時段';
    const cards = hasTime
      ? slotSessions.map((s) => ({ key: s.id, id: s.id, coach: s.coach, sub: s.course, disabled: sessionDisabled(s, bookedIds), note: bookedIds.has(s.id) ? '已預約' : s.seatsLeft <= 0 ? '已額滿' : !s.bookingOpen ? '未開放' : `剩 ${s.seatsLeft} 位`, on: s.id === selSession?.id }))
      : visibleCoaches.map((c) => ({ key: c.id, id: c.id, coach: c, sub: coachTypeLabel(c.type), disabled: false, note: '', on: c.id === selCoach?.id }));
    const slideText = busy
      ? '預約中…'
      : !selCoach
        ? '先選擇教練'
        : !hasTime
          ? '先選擇時段'
          : selDisabledReason ?? (slider > 8 ? '' : '滑動確定預約 ›');
    return (
      <div key={screenKey} className={cls}>
        <div className="topbar" style={{ padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>{hasTime ? '確認預約' : '選擇教練'}</span>
          <button className="press icon-btn" onClick={toggleFav} disabled={!selCoach} aria-pressed={isFav(selCoach?.id)} aria-label={isFav(selCoach?.id) ? '取消收藏教練' : '收藏教練'} style={{ color: 'var(--accentDeep)' }}>
            <IconHeart filled={isFav(selCoach?.id)} />
          </button>
        </div>
        <div className="scroll" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 14, padding: '0 0 20px' }}>
          <label style={{ margin: '0 20px', minHeight: 50, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', borderRadius: 999, background: 'var(--card)' }}>
            <IconSearch size={20} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
            <span className="sr-only">輸入教練名稱</span>
            <input type="search" placeholder={hasTime ? '輸入教練或課程名稱' : '輸入教練名稱'} value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, minWidth: 0, height: 48, border: 0, background: 'transparent', outline: 'none', fontSize: 15 }} />
          </label>
          <div className="hscroll" role="tablist" aria-label="訓練類型" style={{ display: 'flex', gap: 8, padding: '0 20px', flex: '0 0 auto' }}>
            {catTabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={cat === t.id} className={`press chip${cat === t.id ? ' chip-on' : ''}`} onClick={() => setCat(t.id)}>
                {t.name}
              </button>
            ))}
          </div>

          {dayLoading ? (
            <div className="skeleton" style={{ margin: '0 20px', height: 300, borderRadius: 28 }} aria-label="讀取中" />
          ) : selCoach ? (
            <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <section aria-label="教練介紹" style={{ margin: '0 20px', minHeight: 260, borderRadius: 28, background: 'var(--hero)', color: 'var(--onHero)', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: 24 }}>
                <span className="serif breathe" aria-hidden="true" style={{ position: 'absolute', right: -10, top: -40, fontSize: 220, fontWeight: 700, lineHeight: 1, opacity: 0.12 }}>{selCoach.name.charAt(0)}</span>
                <span aria-hidden="true" style={{ position: 'absolute', left: 24, top: 22, fontSize: 12, padding: '6px 12px', borderRadius: 999, background: 'rgba(247,244,237,.16)' }}>{coachTypeLabel(selCoach.type)}</span>
                <span className="serif" style={{ position: 'relative', fontSize: 30, fontWeight: 700 }}>{selCoach.name}</span>
                <span style={{ position: 'relative', fontSize: 15, lineHeight: 1.6, opacity: 0.85, marginTop: 6 }}>
                  {selSession
                    ? `${selSession.course} · ${selSession.minutes} 分鐘 · ${selSession.room.name}${selSession.room.tier === 'VIP' ? '（VIP）' : ''}`
                    : coachTags.length
                      ? `可帶 ${coachTags.join('、')} 課程。選個時段，看看${selCoach.name}的課。`
                      : `選個時段，看看${selCoach.name}的課。`}
                </span>
                {coachTags.length > 0 && (
                  <div style={{ position: 'relative', display: 'flex', gap: 6, marginTop: 14, flexWrap: 'wrap' }}>
                    {coachTags.map((tag) => <span key={tag} style={{ fontSize: 12, padding: '5px 10px', borderRadius: 999, border: '1px solid rgba(247,244,237,.35)' }}>{tag}</span>)}
                  </div>
                )}
              </section>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span className="muted" style={{ padding: '0 24px', fontSize: 13 }}>{hasTime ? '此時段有開課、還能預約的教練' : '所有教練'}</span>
                <div className="hscroll" style={{ display: 'flex', gap: 10, padding: '0 20px' }}>
                  {cards.map((c) => (
                    <button
                      key={c.key}
                      className="press snap"
                      aria-pressed={c.on}
                      disabled={c.disabled}
                      onClick={() => (hasTime ? setSessionId(c.id) : setCoachId(c.id))}
                      style={{ flex: '0 0 132px', height: 150, borderRadius: 22, padding: 14, textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: c.on ? 'var(--accent)' : 'var(--card)', color: c.on ? 'var(--onAccent)' : 'var(--text)', boxShadow: c.on ? '0 10px 22px var(--navShadow)' : 'none', opacity: c.disabled && !c.on ? 0.45 : 1 }}
                    >
                      <span className="serif" style={{ width: 44, height: 44, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 700, background: c.on ? 'var(--onAccent)' : 'var(--soft)', color: c.on ? 'var(--accent)' : 'var(--accentDeep)' }}>{c.coach.name.charAt(0)}</span>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.coach.name}</span>
                        <span style={{ fontSize: 12, opacity: 0.8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.sub}</span>
                        {c.note && <span style={{ fontSize: 11, opacity: 0.75 }}>{c.note}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ margin: '0 20px', borderRadius: 24, background: 'var(--card)', display: 'flex', flexDirection: 'column' }}>
                <InfoRow icon={<IconClock size={20} />} label="時間" value={whenLabel} action={<button className="press" onClick={pickTimeForCoach} style={{ fontSize: 14, fontWeight: 500, color: 'var(--accentDeep)', padding: '8px 12px', borderRadius: 999, background: 'var(--soft)', whiteSpace: 'nowrap' }}>{hasTime ? '換時段' : '選時段'}</button>} />
                {selSession && <InfoRow icon={<IconClass />} label="課程" value={`${selSession.course} · ${selSession.category.name}`} sub={`${selSession.minutes} 分鐘 · ${selSession.room.name} · 剩 ${selSession.seatsLeft} / ${selSession.capacity} 位`} />}
                <InfoRow icon={<IconPin />} label="場館" value={branch?.name ?? ''} />
                {selSession && payment && <InfoRow icon={<IconTicket />} label="扣抵" value={payment.label} warn={!payment.pay} last />}
              </div>
            </div>
          ) : (
            <div className="empty" style={{ margin: '30px 20px', padding: '32px 24px' }}>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{hasTime ? '這個時段沒有可預約的教練' : '找不到符合的教練'}</span>
              <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>只會顯示有排班、而且還能接課的教練。換個分類或時段試試看。</span>
              <button className="press" onClick={hasTime ? pickTimeForCoach : () => { setCat('all'); setQuery(''); }} style={{ marginTop: 8, height: 48, padding: '0 22px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>
                {hasTime ? '換個時段' : '顯示全部教練'}
              </button>
            </div>
          )}
        </div>

        <div style={{ padding: '12px 20px 26px', background: 'var(--bg)', borderTop: '1px solid var(--lineSoft)', display: 'flex', flexDirection: 'column', gap: 8, flex: '0 0 auto' }}>
          <label className="slide-wrap" style={{ ['--v' as string]: slider } as CSSProperties}>
            <span className="sr-only">滑動確定預約</span>
            <input
              className="slide"
              type="range"
              min={0}
              max={100}
              step={1}
              value={slider}
              disabled={cantBook}
              aria-valuetext={slideText || '放開即預約'}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSlider(v);
                if (v >= SLIDE_DONE) void book();
              }}
              onPointerUp={() => slider < SLIDE_DONE && setSlider(0)}
              onTouchEnd={() => slider < SLIDE_DONE && setSlider(0)}
              onKeyUp={() => slider < SLIDE_DONE && setSlider(0)}
            />
            <span aria-hidden="true" className="slide-label" style={cantBook && !busy ? { fontSize: 14, letterSpacing: '.04em' } : undefined}>{slideText}</span>
          </label>
          <button className="press" onClick={() => void book()} disabled={cantBook} style={{ height: 36, fontSize: 13, color: 'var(--muted)', textDecoration: 'underline', opacity: cantBook ? 0.5 : 1 }}>
            或點這裡確定預約
          </button>
        </div>
      </div>
    );
  }

  // ---------- done ----------
  function renderDone() {
    const s = lastBooked?.session;
    const d = s ? localDateOf(s.startAt, tz) : null;
    let quotaNote = '';
    if (s && summary) {
      const plan = choosePayment(s, summary, tz);
      quotaNote = plan.pay ? plan.label.replace(/^.* · /, '') : plan.reason ?? '';
    }
    return (
      <div key={screenKey} className="screen" style={{ alignItems: 'center', justifyContent: 'center', padding: '0 28px', gap: 14, textAlign: 'center' }}>
        <div className="check-ring" style={{ width: 108, height: 108, borderRadius: '50%', background: 'var(--accent)', color: 'var(--onAccent)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 14px var(--soft)' }}>
          <IconCheck />
        </div>
        <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', marginTop: 18, width: '100%' }}>
          <h1 className="serif" style={{ fontSize: 30, fontWeight: 700 }}>預約成功</h1>
          <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>
            {s && d ? `${fmtDate(d)} ${localTimeOf(s.startAt, tz)}，${s.coach.name}・${s.course}。` : ''}
            {remind ? '課前提醒已開啟。' : ''}
          </p>
          {lastBooked && (
            <span style={{ fontSize: 13, padding: '6px 14px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)' }}>
              已扣抵：{lastBooked.payLabel.split(' · ')[0]}{quotaNote ? ` · 現在${quotaNote}` : ''}
            </span>
          )}
          <div style={{ display: 'flex', gap: 3, width: '100%', marginTop: 22 }}>
            <button className="press" onClick={goMine} style={{ flex: 1, height: 56, borderRadius: '999px 8px 8px 999px', background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>我的預約</button>
            <button className="press" onClick={goHome} style={{ flex: 1, height: 56, borderRadius: '8px 999px 999px 8px', background: 'var(--accent)', color: 'var(--onAccent)', fontWeight: 500 }}>回首頁</button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- mine ----------
  function renderMine() {
    const up = bookings?.upcoming ?? [];
    const hist = bookings?.history ?? [];
    const statusLabel = (b: BookingRow) =>
      b.status === 'CANCELLED' ? (b.cancelReason === 'SESSION_CANCELLED' ? '停課已退還' : '已取消') : b.status === 'REDEEMED' ? '已上課' : '已結束';
    return (
      <div key={screenKey} className={cls}>
        <div className="topbar" style={{ justifyContent: 'flex-start', gap: 12, padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <h1 className="serif" style={{ fontSize: 22, fontWeight: 700 }}>我的預約</h1>
        </div>
        <div className="scroll stagger" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '6px 20px 110px' }}>
          {bookings === null && [0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 136, borderRadius: 24 }} />)}
          {up.map((b) => {
            const d = localDateOf(b.session.startAt, tz);
            return (
              <div key={b.id} style={{ padding: '18px 18px 16px', borderRadius: 24, background: 'var(--card)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span style={{ width: 56, height: 60, borderRadius: 16, background: 'var(--soft)', color: 'var(--accentDeep)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}>
                    <span style={{ fontSize: 11 }}>{monthOf(d)} 月</span>
                    <span className="serif" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.1 }}>{dayOf(d)}</span>
                  </span>
                  <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                    <span style={{ fontSize: 16, fontWeight: 700 }}>{localTimeOf(b.session.startAt, tz)} · {b.session.coach.name}</span>
                    <span className="muted" style={{ fontSize: 13 }}>{weekdayLabel(d)} · {b.session.course} · {b.session.branch.name}</span>
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {b.cancellable ? `課前 ${branch?.cancelDeadlineHours ?? 12} 小時前可免費取消` : `已超過取消期限（課前 ${branch?.cancelDeadlineHours ?? 12} 小時）`}
                  </span>
                  <button className="press" onClick={() => setCancelId(b.id)} disabled={!b.cancellable} style={{ height: 40, padding: '0 16px', borderRadius: 999, border: '1px solid var(--line)', fontSize: 14, whiteSpace: 'nowrap', opacity: b.cancellable ? 1 : 0.4 }}>
                    取消預約
                  </button>
                </div>
              </div>
            );
          })}
          {bookings !== null && up.length === 0 && (
            <div className="empty" style={{ marginTop: 40 }}>
              <span className="breathe" style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--soft)', color: 'var(--accentDeep)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IconCalendar /></span>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700, marginTop: 6 }}>還沒有預約</span>
              <span className="muted" style={{ fontSize: 14 }}>挑一堂課，開始這週的訓練。</span>
              <button className="press" onClick={() => go('method')} style={{ marginTop: 10, height: 52, padding: '0 26px', borderRadius: 999, background: 'var(--accent)', color: 'var(--onAccent)', fontWeight: 500 }}>立即預約</button>
            </div>
          )}
          {hist.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 18 }}>
              <h2 className="muted" style={{ fontSize: 13, letterSpacing: '.14em', fontWeight: 500, margin: '0 4px 8px' }}>歷史紀錄</h2>
              {hist.map((b, i) => {
                const d = localDateOf(b.session.startAt, tz);
                const r = hist.length === 1 ? '24px' : i === 0 ? '24px 24px 8px 8px' : i === hist.length - 1 ? '8px 8px 24px 24px' : '8px';
                return (
                  <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: r, background: 'var(--card)' }}>
                    <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: 15, fontWeight: 500 }}>{monthOf(d)}/{dayOf(d)} {localTimeOf(b.session.startAt, tz)} · {b.session.course}</span>
                      <span className="muted" style={{ fontSize: 12 }}>{b.session.coach.name} · {b.session.branch.name}</span>
                    </span>
                    <span style={{ fontSize: 12, padding: '4px 10px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', whiteSpace: 'nowrap' }}>{statusLabel(b)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------- favourites ----------
  function renderFav() {
    return (
      <div key={screenKey} className={cls}>
        <div className="topbar" style={{ padding: '0 24px' }}><h1 className="serif" style={{ fontSize: 24, fontWeight: 700 }}>收藏的教練</h1></div>
        <div className="scroll stagger" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 20px 110px' }}>
          {favs.map((f, i) => {
            const n = favs.length;
            const r = n === 1 ? '28px' : i === 0 ? '28px 28px 8px 8px' : i === n - 1 ? '8px 8px 28px 28px' : '8px';
            const still = coachById(f.id);
            return (
              <button key={f.id} className="press list-row" style={{ borderRadius: r }} onClick={() => startByCoach('', f.id)}>
                <span className="serif avatar" style={{ fontSize: 19, fontWeight: 700 }}>{f.name.charAt(0)}</span>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 16, fontWeight: 500 }}>{f.name}</span>
                  <span className="muted" style={{ fontSize: 13 }}>{coachTypeLabel(f.type)}{coaches.length && !still ? ' · 目前不在此分館' : ''}</span>
                </span>
                <IconChevron style={{ color: 'var(--muted)' }} />
              </button>
            );
          })}
          {favs.length === 0 && (
            <div className="empty" style={{ marginTop: 40 }}>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>還沒有收藏的教練</span>
              <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>在教練頁點右上角的愛心，就會出現在這裡。</span>
              <button className="press" onClick={() => startByCoach('', null, ['home', 'fav'])} style={{ marginTop: 10, height: 48, padding: '0 22px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>瀏覽教練</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------- settings ----------
  function renderSettings() {
    const ms = summary?.memberships ?? [];
    const rows: ReactNode[] = [];
    const themeNote = themeOverride === null ? '跟隨系統設定' : isDark ? '已開啟' : '已關閉';
    rows.push(
      <div key="dark" style={{ minHeight: 76, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 18px', background: 'var(--card)' }}>
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 500 }}>深色模式</span>
          <span className="muted" style={{ fontSize: 13 }}>
            {themeNote}
            {themeOverride !== null && (
              <>
                {' · '}
                <button className="press" onClick={followSystem} style={{ fontSize: 13, textDecoration: 'underline', color: 'var(--accentDeep)' }}>改回跟隨系統</button>
              </>
            )}
          </span>
        </span>
        <button className="press switch" role="switch" aria-checked={isDark} aria-label="深色模式" onClick={toggleDark}><span className="ind" /></button>
      </div>,
    );
    rows.push(
      <div key="remind" style={{ minHeight: 76, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 18px', background: 'var(--card)' }}>
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 500 }}>課前提醒</span>
          <span className="muted" style={{ fontSize: 13 }}>開課前 2 小時通知（推播功能即將開放）</span>
        </span>
        <button className="press switch" role="switch" aria-checked={remind} aria-label="課前提醒" onClick={() => { setRemind(!remind); save('athens.remind', !remind); }}><span className="ind" /></button>
      </div>,
    );
    for (const m of ms) {
      const price = priceLabel(m.monthlyPrice, m.planName, ' / 月');
      rows.push(
        <div key={m.id} style={{ minHeight: 76, display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px', background: 'var(--card)' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>會員方案</span>
            <span className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
              {m.planName} · {m.contractMonths ? `綁約 ${m.contractMonths} 個月` : '無綁約'} · {m.billingMode === 'RECURRING' ? '定期月扣' : '每月自行繳費'}
              {price ? ` · ${price}` : ''}
            </span>
          </span>
        </div>,
      );
    }
    for (const w of summary?.wallets ?? []) {
      const price = w.plan ? priceLabel(w.plan.price, w.plan.name) : null;
      rows.push(
        <div key={w.id} style={{ minHeight: 76, display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px', background: 'var(--card)' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>{w.name}</span>
            <span className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
              剩 {w.balance} 點 · {fmtDateShortOf(w.expiresAt)} 到期{w.plan ? ` · ${w.plan.name}${price ? ` ${price}` : ''}` : ''}
            </span>
          </span>
        </div>,
      );
    }
    rows.push(
      <div key="me" style={{ minHeight: 76, display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px', background: 'var(--card)' }}>
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 500 }}>{summary?.member?.name ?? '會員'}</span>
          <span className="muted" style={{ fontSize: 13 }}>{summary?.member ? maskPhone(summary.member.phone) + ' · ' : ''}{branch?.name ?? ''}</span>
        </span>
      </div>,
    );
    return (
      <div key={screenKey} className={cls}>
        <div className="topbar" style={{ padding: '0 24px' }}><h1 className="serif" style={{ fontSize: 24, fontWeight: 700 }}>設定</h1></div>
        <div className="scroll stagger" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 20px 110px' }}>
          {rows.map((r, i) => (
            <div key={i} style={{ borderRadius: rows.length === 1 ? 28 : i === 0 ? '28px 28px 8px 8px' : i === rows.length - 1 ? '8px 8px 28px 28px' : 8, overflow: 'hidden' }}>{r}</div>
          ))}
        </div>
      </div>
    );
  }

  // ---------- chrome ----------
  function renderNav() {
    const active = NAV_SCREENS.indexOf(screen);
    const icons = [
      (on: boolean) => <IconHome filled={on} />,
      () => <IconSearch />,
      (on: boolean) => <IconHeart filled={on} />,
      () => <IconSettings />,
    ];
    return (
      <nav aria-label="主選單" style={{ position: 'absolute', left: 12, right: 12, bottom: 14, height: 76, borderRadius: 28, background: 'var(--nav)', boxShadow: '0 10px 30px var(--navShadow)', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', alignItems: 'center', zIndex: 10 }}>
        {NAV_LABELS.map((label, i) => {
          const on = i === active;
          return (
            <button key={label} className="press" onClick={() => navPick(i)} aria-current={on ? 'page' : undefined} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: 64, justifyContent: 'center' }}>
              <span className="ind" style={{ width: on ? 64 : 40, height: 32, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: on ? 'var(--soft)' : 'transparent', color: on ? 'var(--accentDeep)' : 'var(--muted)' }}>
                {icons[i](on)}
              </span>
              <span style={{ fontSize: 12, fontWeight: on ? 700 : 500, color: on ? 'var(--text)' : 'var(--muted)' }}>{label}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  function renderCancelSheet() {
    const b = bookings?.upcoming.find((x) => x.id === cancelId);
    if (!b) return null;
    const d = localDateOf(b.session.startAt, tz);
    return (
      <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && !cancelBusy && setCancelId(null)}>
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="cancel-title" style={{ width: '100%', padding: '26px 22px 30px', borderRadius: '28px 28px 0 0', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span id="cancel-title" className="serif" style={{ fontSize: 22, fontWeight: 700 }}>確定要取消這堂課？</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
            {fmtDate(d)} {localTimeOf(b.session.startAt, tz)} · {b.session.coach.name} · {b.session.course}。取消後名額會釋出，{b.paymentSource === 'WALLET' ? '點數' : '堂數'}會退回你的{b.paymentSource === 'WALLET' ? '帳戶' : '方案'}。
          </span>
          <div style={{ display: 'flex', gap: 3, marginTop: 10 }}>
            <button className="press" autoFocus onClick={() => setCancelId(null)} disabled={cancelBusy} style={{ flex: 1, height: 56, borderRadius: '999px 8px 8px 999px', background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>保留</button>
            <button className="press" onClick={() => void doCancel()} disabled={cancelBusy} style={{ flex: 1, height: 56, borderRadius: '8px 999px 999px 8px', background: 'var(--danger)', color: isDark ? '#40250F' : '#FFFFFF', fontWeight: 500 }}>
              {cancelBusy ? '取消中…' : '確定取消'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function maskPhone(p: string) {
  return p.length >= 7 ? `${p.slice(0, 4)}***${p.slice(-3)}` : p;
}

function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button className="press icon-btn" onClick={onClick} aria-label="返回">
      <IconBack />
    </button>
  );
}

function EntryRow({ radius, icon, title, sub, badge, onClick }: { radius: string; icon: ReactNode; title: string; sub: string; badge?: number; onClick: () => void }) {
  return (
    <button className="press list-row" onClick={onClick} style={{ borderRadius: radius }} aria-label={badge ? `${title}，${sub}` : undefined}>
      <span className="avatar">{icon}</span>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 16, fontWeight: 500 }}>{title}</span>
        <span className="muted" style={{ fontSize: 13 }}>{sub}</span>
      </span>
      {badge ? (
        <span aria-hidden="true" style={{ minWidth: 24, height: 24, borderRadius: 12, background: 'var(--accent)', color: 'var(--onAccent)', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 7px' }}>{badge}</span>
      ) : null}
      <IconChevron style={{ color: 'var(--muted)' }} />
    </button>
  );
}

function MethodCard({ radius, icon, title, sub, onClick }: { radius: string; icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button className="press" onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '22px 20px', borderRadius: radius, background: 'var(--card)', textAlign: 'left' }}>
      <span style={{ width: 52, height: 52, borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--soft)', color: 'var(--accentDeep)', flex: '0 0 auto' }}>{icon}</span>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="serif" style={{ fontSize: 19, fontWeight: 700 }}>{title}</span>
        <span className="muted" style={{ fontSize: 13 }}>{sub}</span>
      </span>
      <IconChevron style={{ color: 'var(--muted)' }} />
    </button>
  );
}

function InfoRow({ icon, label, value, sub, action, warn, last }: { icon: ReactNode; label: string; value: string; sub?: string; action?: ReactNode; warn?: boolean; last?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '16px 18px', borderBottom: last ? 'none' : '1px solid var(--lineSoft)' }}>
      <span style={{ color: 'var(--accentDeep)', display: 'flex', flex: '0 0 auto' }}>{icon}</span>
      <span className="muted" style={{ fontSize: 14, width: 40, flex: '0 0 auto' }}>{label}</span>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 15, fontWeight: 500, color: warn ? 'var(--danger)' : undefined }}>{value}</span>
        {sub && <span className="muted" style={{ fontSize: 12 }}>{sub}</span>}
      </span>
      {action}
    </div>
  );
}
