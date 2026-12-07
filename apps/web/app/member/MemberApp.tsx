'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  ApiError, createApi, type BookingRow, type BranchInfo, type Category, type CoachRow, type CoachType, type MyBookings,
  type SessionRow, type Summary,
} from './api';
import { errorMessage } from './errors';
import {
  addDaysTo, coachTypeLabel, dayOf, daysInMonth, fmtDate, localDateOf, localTimeOf, monthOf, monthStart, weekdayLabel, weekdayOf,
} from './format';
import { choosePayment, groupSlots, paidBadge, sessionDisabled, uuid } from './logic';
import { load, save, THEME_KEY } from './storage';
import { BackBtn } from './ui';
import CafeApp from './CafeApp';
import MemberHud from './MemberHud';
import EntryPass from './EntryPass';
import HomeGeo from './HomeGeo'; // the Greek line-art version (temple, owl, φ spiral) is in ./HomeAgora
import HomeMascot from './HomeMascot';
import Splash from './Splash';
import CalendarApp from './CalendarApp';
import ProfileApp from './ProfileApp';
import {
  IconArrow, IconBack, IconCalendar, IconCalendarCheck, IconCheck, IconChevron, IconClass, IconCoffee, IconClock, IconGroup, IconHeart, IconHome,
  IconMenu, IconPerson, IconPin, IconIdCard, IconQr, IconSearch, IconTicket,
} from './icons';

export interface MemberAppProps { apiUrl: string; tenantId: string; branchId: string; memberId: string }

type Screen = 'calendar' | 'home' | 'method' | 'date' | 'time' | 'coach' | 'done' | 'mine' | 'fav' | 'profile' | 'cafe';
type Mode = 'time' | 'coach';
interface FavCoach { id: string; name: string; type: CoachType }
interface Toast { msg: string; error: boolean; id: number }

/** Bottom nav. `key` also names the element (className `nav-item nav-<key>`). */
const NAV_ITEMS = [
  { key: 'home', label: '首頁', screen: 'home' },
  { key: 'calendar', label: '行事曆', screen: 'calendar' },
  { key: 'cafe', label: '點餐', screen: 'cafe' },
  { key: 'fav', label: '收藏', screen: 'fav' },
  { key: 'profile', label: '會員檔案', screen: 'profile' },
] as const satisfies readonly { key: string; label: string; screen: Screen }[];
type NavKey = (typeof NAV_ITEMS)[number]['key'];
const HOME_TABS = ['推薦', '熱門', '我', '已收藏'];
const SLIDE_DONE = 96;
/** The member must type this to confirm cancelling a booking. */
const CANCEL_PHRASE = '確定取消';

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
  const [cancelTyped, setCancelTyped] = useState('');
  const [cancelStep, setCancelStep] = useState<'ask' | 'confirm'>('ask'); // the type-to-confirm box only appears after tapping 取消預約
  const [cafeNav, setCafeNav] = useState(true);
  const [profileNav, setProfileNav] = useState(true);
  const [entryPass, setEntryPass] = useState<{ x: number; y: number } | null>(null);
  const [photoView, setPhotoView] = useState<{ src: string; name: string } | null>(null);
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
  const [remind, setRemind] = useState(true);

  useEffect(() => {
    setFavs(load<FavCoach[]>(favKey, []));
    setThemeOverride(load<'light' | 'dark' | null>(THEME_KEY, null));
    setRemind(load<boolean>('athens.remind', true));
  }, [favKey]);

  useEffect(() => {
    const el = document.documentElement;
    if (themeOverride) el.dataset.theme = themeOverride;
    else delete el.dataset.theme;
  }, [themeOverride]);
  const isDark = themeOverride === 'dark';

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
  const [calendarDate, setCalendarDate] = useState<string | null>(null);
  const windowEnd = addDaysTo(today, branch?.bookingOpenDays ?? 7);
  const bookedIds = useMemo(() => new Set((bookings?.upcoming ?? []).map((b) => b.session.id)), [bookings]);
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? '';
  const coachById = (id: string) => coaches.find((c) => c.id === id);
  const upcomingCount = bookings?.upcoming.length ?? summary?.upcomingBookings ?? 0;

  // ---------- navigation helpers ----------
  const resetSlider = () => setSlider(0);
  function go(next: Screen, hist?: Screen[]) {
    setPhotoView(null);
    setHistory(hist ?? [...history, screen]);
    setScreen(next);
    setDir('fwd');
    setScreenKey((k) => k + 1);
    resetSlider();
  }
  function jump(next: Screen, d: 'fwd' | 'back', hist: Screen[]) {
    setPhotoView(null);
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
    go('coach', screen === 'calendar' ? ['home', 'calendar'] : ['home']);
  }
  function pickTimeForCoach() {
    setMonthOffset(0);
    go('date');
  }
  function navPick(key: NavKey) {
    if (key === 'home') goHome();
    else jump(NAV_ITEMS.find((n) => n.key === key)!.screen, 'fwd', ['home']);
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
  // touching the slider while it's still locked: shake it, and scroll to + flash whatever is still missing
  const flagMissing = (wrap: HTMLElement) => {
    const scr = wrap.closest('.coach-screen');
    const missing = !selCoach ? scr?.querySelector<HTMLElement>('.empty') : !hasTime ? scr?.querySelector<HTMLElement>('.time-row') : null;
    attention(wrap);
    if (missing) {
      missing.scrollIntoView({ behavior: 'smooth', block: 'center' });
      attention(missing);
    }
    navigator.vibrate?.(40);
  };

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
    if (!b || cancelBusy || cancelTyped.trim() !== CANCEL_PHRASE) return;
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

  useEffect(() => {
    setCancelTyped('');
    setCancelStep('ask');
  }, [cancelId]);

  // ---------- theme ----------
  function toggleDark() {
    const next = isDark ? 'light' : 'dark';
    setThemeOverride(next);
    save(THEME_KEY, next);
  }
  function useDefaultTheme() {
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
  const showNav = ['home', 'calendar', 'mine', 'fav'].includes(screen) || (screen === 'cafe' && cafeNav) || (screen === 'profile' && profileNav);
  const toastBottom = screen === 'cafe' ? (cafeNav ? 192 : 108) : showNav ? 104 : screen === 'coach' ? 150 : 28; // px above the safe area

  return (
    <div className="app">
      {screen === 'home' && renderHome()}
      {screen === 'calendar' && <CalendarApp api={api} tz={tz} today={today} bookings={bookings} selected={calendarDate ?? today} onSelect={setCalendarDate} onOpen={openSession} onCancel={setCancelId} />}
      {screen === 'method' && renderMethod()}
      {screen === 'date' && renderDate()}
      {screen === 'time' && renderTime()}
      {screen === 'coach' && renderCoach()}
      {screen === 'done' && renderDone()}
      {screen === 'mine' && renderMine()}
      {screen === 'fav' && renderFav()}
      {screen === 'profile' && (
        <ProfileApp api={api} tz={tz} branchName={branch?.name ?? ''} wallets={summary?.wallets ?? []} prefs={prefRows()} onNavVisible={setProfileNav} flash={flash} />
      )}
      {screen === 'cafe' && <CafeApp api={api} tz={tz} branchName={branch?.name ?? ''} isDark={isDark} onExit={goHome} onNavVisible={setCafeNav} flash={flash} />}
      {showNav && renderNav()}
      {cancelId && renderCancelSheet()}
      {photoView && renderPhotoView()}
      {entryPass && (
        <EntryPass memberName={summary?.member?.name ?? '會員'} branchName={branch?.name ?? ''} seed={`${props.tenantId}:${props.memberId}`} origin={entryPass} onClose={() => setEntryPass(null)} />
      )}
      <div aria-live="polite" role="status" className="sr-only">{toast?.msg}</div>
      <Splash ready={!!branch && summary !== null && sessions !== null} />
      {toast && (
        <div key={toast.id} className={`toast sheet${toast.error ? ' error' : ''}`} style={{ bottom: `calc(${toastBottom}px + var(--sab))` }} aria-hidden="true">
          {toast.msg}
        </div>
      )}
    </div>
  );

  // ---------- home ----------
  function renderHome() {
    const featured = homeFeatured();
    return (
      <div key={screenKey} className={`${cls} home-screen`}>
        <HomeGeo />
        <MemberHud summary={summary} tz={tz} today={today} tenantName={branch?.tenantName ?? '雅典健身'} />

        <nav className="home-tabs" aria-label="分類" style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', margin: '10px 20px 0', padding: 4, borderRadius: 999, background: 'var(--card)' }}>
          <div className="ind" style={{ position: 'absolute', top: 4, left: 4, height: 34, width: 'calc((100% - 8px) / 4)', borderRadius: 999, background: 'var(--accent)', transform: `translateX(calc(${homeTab} * 100%))` }} />
          {HOME_TABS.map((label, i) => (
            <button
              key={label}
              className="press"
              aria-pressed={i === homeTab}
              onClick={() => setHomeTab(i)}
              style={{ position: 'relative', height: 34, borderRadius: 999, fontSize: 14, fontWeight: 500, color: i === homeTab ? 'var(--onAccent)' : 'var(--muted)', transition: 'color .3s' }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="scroll stagger home-content" style={{ flex: 1, minHeight: 0, padding: '12px 0 calc(110px + var(--sab))', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form className="home-search"
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 20px' }}
            onSubmit={(e) => {
              e.preventDefault();
              startByCoach(homeQuery);
            }}
          >
            <label className="home-search-field ath-field-shell" style={{ flex: 1, minWidth: 0, height: 44, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--bg)' }}>
              <IconSearch size={20} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
              <span className="sr-only">搜尋課程或教練</span>
              <input type="search" enterKeyHint="search" placeholder="搜尋課程或教練" value={homeQuery} onChange={(e) => setHomeQuery(e.target.value)} style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', outline: 'none', fontSize: 15 }} />
            </label>
            <button type="button" className="press entry-pass-btn" onClick={(e) => {
                const b = e.currentTarget.getBoundingClientRect();
                const a = e.currentTarget.closest('.app')!.getBoundingClientRect();
                setEntryPass({ x: b.left + b.width / 2 - (a.left + a.width / 2), y: b.top + b.height / 2 - (a.top + a.height / 2) });
              }} aria-label="入場 QR Code" style={{ width: 44, height: 44, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent)', color: 'var(--onAccent)', flex: '0 0 auto', boxShadow: '0 6px 14px var(--navShadow)' }}>
              <IconQr />
            </button>
          </form>


          <div className="featured-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '0 24px' }}>
              <h2 className="serif" style={{ fontSize: 17, fontWeight: 700 }}>{featured.title}</h2>
            </div>
            {sessions === null ? (
              <div style={{ display: 'flex', gap: 6, margin: '0 20px', overflow: 'hidden' }}>
                {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ flex: '0 0 160px', height: 112, borderRadius: 22 }} />)}
              </div>
            ) : featured.items.length === 0 ? (
              <div style={{ margin: '0 20px', padding: '22px 20px', borderRadius: 24, background: 'var(--card)', fontSize: 14, lineHeight: 1.6 }} className="muted">
                {featured.empty}
              </div>
            ) : (
              <div ref={idleNudge} className="hscroll featured-carousel" style={{ display: 'flex', gap: 6, margin: '0 20px' }}>
                {featured.items.map((it, i) => {
                  const dark = i % 2 === 0;
                  const bg = dark ? 'var(--featuredDeep)' : 'var(--featuredWarm)';
                  const fg = dark ? 'var(--onHero)' : 'var(--onAccent)';
                  return (
                    <button key={it.key} className="press snap featured-card" onClick={it.onClick} style={{ flex: '0 0 160px', height: 112, borderRadius: 22, background: bg, color: fg, position: 'relative', overflow: 'hidden', textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: '12px 14px' }}>
                      <span aria-hidden="true" style={{ position: 'absolute', right: -24, top: -24, width: 120, height: 120, borderRadius: '50%', border: '1px solid var(--ringSoft)' }} />
                      <span aria-hidden="true" style={{ position: 'absolute', right: 14, top: 14, fontSize: 12, letterSpacing: '.14em', opacity: 0.7, maxWidth: '70%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.en}</span>
                      {it.badge && <span style={{ position: 'absolute', left: 14, top: 12, fontSize: 11, padding: '4px 10px', borderRadius: 999, background: 'rgba(247,244,237,.18)' }}>{it.badge}</span>}
                      <span className="serif" style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.3 }}>{it.name}</span>
                      <span style={{ fontSize: 12, opacity: 0.85, marginTop: 4 }}>{it.meta}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="home-divider" style={{ height: 1, background: 'var(--line)', margin: '0 24px', opacity: 0.6 }} />

          <div className="home-entry-list" style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '0 20px' }}>
            <EntryRow name="entry-book-now" radius="28px 28px 8px 8px" icon={<IconPerson />} title="立即預約" sub="依教練或依時間挑選課程" onClick={() => go('method')} />
            <EntryRow name="entry-group-class" radius="8px" icon={<IconGroup />} title="團課預約" sub="從日期與時段找團課" onClick={startByTime} />
            <EntryRow
              name="entry-my-bookings"
              radius="8px 8px 28px 28px"
              icon={<IconCalendarCheck size={22} />}
              title="我的預約"
              sub={upcomingCount > 0 ? `${upcomingCount} 堂課即將到來` : '查看或取消已預約的課程'}
              badge={upcomingCount || undefined}
              onClick={goMine}
            />
          </div>
        </div>
        <HomeMascot />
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

  // ---------- method ----------
  function renderMethod() {
    return (
      <div key={screenKey} className={`${cls} method-screen`} style={{ padding: '0 20px' }}>
        <div className="topbar"><BackBtn onClick={back} /></div>
        <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '24px 4px 0' }}>
          <span className="muted" style={{ fontSize: 13, letterSpacing: '.24em' }}>STEP 1</span>
          <h1 className="serif" style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.3 }}>你想怎麼預約？</h1>
          <p className="muted" style={{ margin: '0 0 18px', fontSize: 15, lineHeight: 1.6 }}>已經有喜歡的教練就從教練開始，只想排進行程就從時間開始。</p>
          <MethodCard name="method-by-coach" radius="28px 28px 8px 8px" icon={<IconPerson size={26} />} title="依據教練" sub="先選教練，再挑他有排班的時段" onClick={() => startByCoach()} />
          <MethodCard name="method-by-time" radius="8px 8px 28px 28px" icon={<IconClock size={26} />} title="依據時間" sub="先選日期與時段，只顯示有空的教練" onClick={startByTime} />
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
      <div key={screenKey} className={`${cls} date-screen`} style={{ padding: '0 20px calc(28px + var(--sab))' }}>
        <div className="topbar">
          <BackBtn onClick={back} />
          <span className="muted" style={{ fontSize: 13 }}>{mode === 'coach' ? coachName ?? '' : 'STEP 2 / 4'}</span>
        </div>
        <div className="stagger scroll" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 4px 16px' }}>
          <h1 className="serif" style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.3 }}>想要訓練的日期</h1>
          <p className="muted" style={{ margin: '0 0 8px', fontSize: 14 }}>
            開放預約今天起 {branch?.bookingOpenDays ?? 7} 天內的課程{coachName ? `，只顯示${coachName}有課的日期` : ''}
          </p>
          <div className="date-calendar" style={{ padding: '18px 16px 14px', borderRadius: 28, background: 'var(--card)' }}>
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
      <div key={screenKey} className={`${cls} time-screen`} style={{ padding: '0 20px calc(28px + var(--sab))' }}>
        <div className="topbar">
          <BackBtn onClick={back} />
          <span className="muted" style={{ fontSize: 13 }}>{mode === 'coach' ? selCoach?.name ?? '' : 'STEP 3 / 4'}</span>
        </div>
        <div className="scroll stagger time-slot-list" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '8px 4px 16px' }}>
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
    const selPhotos = selCoach ? coachById(selCoach.id) : undefined;
    const coachTags = (selPhotos?.categoryIds ?? []).map(catName).filter(Boolean);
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
          : selDisabledReason ?? (slider > 8 ? '' : '滑動確定預約');
    return (
      <div key={screenKey} className={`${cls} coach-screen`}>
        <div className="topbar" style={{ padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>{hasTime ? '確認預約' : '選擇教練'}</span>
          <button className="press icon-btn" onClick={toggleFav} disabled={!selCoach} aria-pressed={isFav(selCoach?.id)} aria-label={isFav(selCoach?.id) ? '取消收藏教練' : '收藏教練'} style={{ color: 'var(--accentDeep)' }}>
            <IconHeart filled={isFav(selCoach?.id)} />
          </button>
        </div>
        <div className="scroll coach-content" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '0 0 16px' }}>
          <label className="coach-search ath-field-shell" style={{ margin: '0 20px', minHeight: 46, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', borderRadius: 999, background: 'var(--card)' }}>
            <IconSearch size={20} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
            <span className="sr-only">輸入教練名稱</span>
            <input type="search" placeholder={hasTime ? '輸入教練或課程名稱' : '輸入教練名稱'} value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, minWidth: 0, height: 44, border: 0, background: 'transparent', outline: 'none', fontSize: 15 }} />
          </label>
          <div className="hscroll coach-category-tabs" role="tablist" aria-label="訓練類型" style={{ display: 'flex', gap: 8, padding: '0 20px', flex: '0 0 auto' }}>
            {catTabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={cat === t.id} className={`press chip${cat === t.id ? ' chip-on' : ''}`} onClick={() => setCat(t.id)}>
                {t.name}
              </button>
            ))}
          </div>

          {dayLoading ? (
            <div className="skeleton" style={{ margin: '0 20px', height: 188, borderRadius: 28 }} aria-label="讀取中" />
          ) : selCoach ? (
            <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <section aria-label="教練介紹" className="coach-hero">
                <Photo
                  key={selCoach.id}
                  src={selPhotos?.photoUrl}
                  alt=""
                  className="coach-hero-photo"
                  fallback={<span className="serif" aria-hidden="true" style={{ position: 'absolute', right: -6, top: -34, fontSize: 180, fontWeight: 700, lineHeight: 1, opacity: 0.12 }}>{selCoach.name.charAt(0)}</span>}
                />
                {selPhotos?.photoUrl && <span className="coach-hero-fade" aria-hidden="true" />}
                {selPhotos?.photoUrl && (
                  <button className="press coach-hero-zoom" onClick={() => setPhotoView({ src: selPhotos.photoUrl!, name: selCoach.name })} aria-label={`查看${selCoach.name}的形象照`} />
                )}
                <div className="coach-hero-text">
                  <span style={{ alignSelf: 'flex-start', fontSize: 12, padding: '5px 11px', borderRadius: 999, background: 'rgba(247,244,237,.16)' }}>{coachTypeLabel(selCoach.type)}</span>
                  <span className="serif" style={{ fontSize: 24, fontWeight: 700, marginTop: 'auto', paddingTop: 12 }}>{selCoach.name}</span>
                  <span className="clamp2" style={{ fontSize: 13, lineHeight: 1.55, opacity: 0.85 }}>
                    {selSession
                      ? `${selSession.course} · ${selSession.minutes} 分鐘 · ${selSession.room.name}${selSession.room.tier === 'VIP' ? '（VIP）' : ''}`
                      : `選個時段，看看${selCoach.name}的課。`}
                  </span>
                  {coachTags.length > 0 && (
                    <div style={{ display: 'flex', gap: 5, marginTop: 10, flexWrap: 'wrap' }}>
                      {coachTags.map((tag) => <span key={tag} style={{ fontSize: 11, padding: '4px 9px', borderRadius: 999, border: '1px solid rgba(247,244,237,.35)' }}>{tag}</span>)}
                    </div>
                  )}
                </div>
              </section>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="muted" style={{ padding: '0 24px', fontSize: 13 }}>{hasTime ? '此時段有開課、還能預約的教練' : '所有教練'}</span>
                <div className="hscroll coach-picker" style={{ display: 'flex', gap: 8, padding: '0 20px' }}>
                  {cards.map((c) => {
                    const meta = [c.sub, c.note].filter(Boolean).join(' · ');
                    return (
                      <button
                        key={c.key}
                        className="press snap coach-chip"
                        aria-pressed={c.on}
                        disabled={c.disabled}
                        onClick={() => (hasTime ? setSessionId(c.id) : setCoachId(c.id))}
                        style={{ flex: '0 0 auto', maxWidth: 200, height: 60, borderRadius: 999, padding: '0 16px 0 6px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 10, background: c.on ? 'var(--accent)' : 'var(--card)', color: c.on ? 'var(--onAccent)' : 'var(--text)', boxShadow: c.on ? '0 8px 18px var(--navShadow)' : 'none', opacity: c.disabled && !c.on ? 0.45 : 1 }}
                      >
                        <CoachAvatar name={c.coach.name} src={coachById(c.coach.id)?.avatarUrl} size={48} on={c.on} />
                        <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                          <span style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.coach.name}</span>
                          <span style={{ fontSize: 12, opacity: 0.8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="booking-info" style={{ margin: '0 20px', borderRadius: 24, background: 'var(--card)', display: 'flex', flexDirection: 'column' }}>
                <InfoRow className="time-row" icon={<IconClock size={20} />} label="時間" value={whenLabel} action={<button className="press time-pick-btn" onClick={pickTimeForCoach} style={{ fontSize: 14, fontWeight: 500, color: 'var(--accentDeep)', padding: '8px 12px', borderRadius: 999, background: 'var(--soft)', whiteSpace: 'nowrap' }}>{hasTime ? '換時段' : '選時段'}</button>} />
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

        <div className="booking-confirm-bar" style={{ padding: '12px 20px calc(26px + var(--sab))', background: 'var(--bg)', borderTop: '1px solid var(--lineSoft)', display: 'flex', flexDirection: 'column', gap: 8, flex: '0 0 auto' }}>
          <label className={`slide-wrap booking-slider${slider > 8 ? ' is-dragging' : ''}`} style={{ ['--v' as string]: slider } as CSSProperties} onPointerDown={cantBook && !busy ? (e) => flagMissing(e.currentTarget) : undefined}>
            <span className="sr-only">滑動確定預約</span>
            <input
              className="slide"
              type="range"
              min={0}
              max={100}
              step={1}
              value={slider}
              disabled={cantBook}
              aria-valuetext={slideText || '繼續向右滑動以確認預約'}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSlider(v);
                if (v >= SLIDE_DONE) void book();
              }}
              onPointerUp={() => slider < SLIDE_DONE && setSlider(0)}
              onTouchEnd={() => slider < SLIDE_DONE && setSlider(0)}
              onKeyUp={() => slider < SLIDE_DONE && setSlider(0)}
            />
            <span className="slide-guides" aria-hidden="true"><i /><i /><i /></span>
            <span aria-hidden="true" className={`slide-label${!cantBook && slider <= 8 ? ' ready' : ''}`} style={cantBook && !busy ? { fontSize: 14, letterSpacing: '.04em' } : undefined}>{slideText}</span>
          </label>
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
      <div key={screenKey} className="screen booking-done-screen" style={{ alignItems: 'center', justifyContent: 'center', padding: '0 28px', gap: 14, textAlign: 'center' }}>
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
      <div key={screenKey} className={`${cls} my-bookings-screen`}>
        <div className="topbar" style={{ justifyContent: 'flex-start', gap: 12, padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <h1 className="serif" style={{ fontSize: 22, fontWeight: 700 }}>我的預約</h1>
        </div>
        <div className="scroll stagger my-bookings-list" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '6px 20px calc(110px + var(--sab))' }}>
          {bookings === null && [0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 136, borderRadius: 24 }} />)}
          {up.map((b) => {
            const d = localDateOf(b.session.startAt, tz);
            return (
              <div key={b.id} className="booking-card" style={{ padding: '18px 18px 16px', borderRadius: 24, background: 'var(--card)', display: 'flex', flexDirection: 'column', gap: 12 }}>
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
                  <button className="press" onClick={() => setCancelId(b.id)} disabled={!b.cancellable} style={{ height: 32, padding: '0 12px', borderRadius: 999, border: '1px solid var(--line)', fontSize: 12.5, whiteSpace: 'nowrap', opacity: b.cancellable ? 1 : 0.4 }}>
                    取消預約
                  </button>
                </div>
              </div>
            );
          })}
          {bookings !== null && up.length === 0 && (
            <div className="empty" style={{ marginTop: 40 }}>
              <span style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--soft)', color: 'var(--accentDeep)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IconCalendar /></span>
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
                  <div key={b.id} className="booking-history-row" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: r, background: 'var(--card)' }}>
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
      <div key={screenKey} className={`${cls} fav-screen`}>
        <div className="topbar" style={{ padding: '0 24px' }}><h1 className="serif" style={{ fontSize: 24, fontWeight: 700 }}>收藏的教練</h1></div>
        <div className="scroll stagger" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 20px calc(110px + var(--sab))' }}>
          {favs.map((f, i) => {
            const n = favs.length;
            const r = n === 1 ? '28px' : i === 0 ? '28px 28px 8px 8px' : i === n - 1 ? '8px 8px 28px 28px' : '8px';
            const still = coachById(f.id);
            return (
              <button key={f.id} className="press list-row fav-coach-row" style={{ borderRadius: r }} onClick={() => startByCoach('', f.id)}>
                <CoachAvatar name={f.name} src={still?.avatarUrl} />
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

  // ---------- preferences (shown inside 會員檔案) ----------
  function prefRows() {
    const rows: ReactNode[] = [];
    const themeNote = themeOverride === null ? '預設淺色' : isDark ? '已開啟' : '已關閉';
    rows.push(
      <div key="dark" style={{ minHeight: 76, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 18px', background: 'var(--card)' }}>
        <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 16, fontWeight: 500 }}>深色模式</span>
          <span className="muted" style={{ fontSize: 13 }}>
            {themeNote}
            {themeOverride !== null && (
              <>
                {' · '}
                <button className="press" onClick={useDefaultTheme} style={{ fontSize: 13, textDecoration: 'underline', color: 'var(--accentDeep)' }}>改回預設淺色</button>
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
    return rows;
  }

  // ---------- chrome ----------
  function renderNav() {
    const icons: Record<NavKey, (on: boolean) => ReactNode> = {
      home: (on) => <IconHome size={24} filled={on} />,
      calendar: () => <IconCalendar size={24} />,
      cafe: () => <IconCoffee size={24} />,
      fav: (on) => <IconHeart size={24} filled={on} />,
      profile: () => <IconIdCard size={24} />,
    };
    return (
      <nav aria-label="主選單" className="bottom-nav" style={{ position: 'absolute', left: 12, right: 12, bottom: 'calc(14px + var(--sab))', height: 76, borderRadius: 28, background: 'var(--nav)', boxShadow: '0 10px 30px var(--navShadow)', display: 'grid', gridTemplateColumns: `repeat(${NAV_ITEMS.length}, minmax(0, 1fr))`, alignItems: 'center', zIndex: 10 }}>
        {NAV_ITEMS.map(({ key, label, screen: target }) => {
          const on = screen === target;
          return (
            <button key={key} className={`press nav-item nav-${key}`} onClick={() => navPick(key)} aria-current={on ? 'page' : undefined} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: 64, justifyContent: 'center' }}>
              <span className="ind" style={{ width: on ? 56 : 40, height: 32, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: on ? 'var(--soft)' : 'transparent', color: on ? 'var(--accentDeep)' : 'var(--muted)' }}>
                {icons[key](on)}
              </span>
              <span style={{ fontSize: 12, fontWeight: on ? 700 : 500, color: on ? 'var(--text)' : 'var(--muted)' }}>{label}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  function renderPhotoView() {
    if (!photoView) return null;
    return (
      <div className="sheet-bg photo-bg" onClick={() => setPhotoView(null)} onKeyDown={(e) => e.key === 'Escape' && setPhotoView(null)}>
        <figure className="sheet" role="dialog" aria-modal="true" aria-label={`${photoView.name}的形象照`} style={{ margin: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <img src={photoView.src} alt={`${photoView.name}的形象照`} style={{ display: 'block', maxWidth: '100%', maxHeight: 'calc(100dvh - 150px)', borderRadius: 28, boxShadow: '0 18px 40px rgba(0,0,0,.35)' }} />
          <figcaption style={{ display: 'flex', alignItems: 'center', gap: 12, color: '#F7F4ED' }}>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>{photoView.name}</span>
            <button className="press" autoFocus onClick={() => setPhotoView(null)} style={{ height: 40, padding: '0 18px', borderRadius: 999, background: 'rgba(247,244,237,.18)', fontSize: 14 }}>關閉</button>
          </figcaption>
        </figure>
      </div>
    );
  }

  function renderCancelSheet() {
    const b = bookings?.upcoming.find((x) => x.id === cancelId);
    if (!b) return null;
    const d = localDateOf(b.session.startAt, tz);
    const cancelOk = cancelTyped.trim() === CANCEL_PHRASE;
    return (
      <div className="sheet-bg cancel-booking-sheet" onClick={(e) => e.target === e.currentTarget && !cancelBusy && setCancelId(null)}>
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="cancel-title" style={{ width: '100%', padding: '26px 22px calc(30px + var(--sab))', borderRadius: '28px 28px 0 0', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span id="cancel-title" className="serif" style={{ fontSize: 22, fontWeight: 700 }}>確定要取消這堂課？</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
            {fmtDate(d)} {localTimeOf(b.session.startAt, tz)} · {b.session.coach.name} · {b.session.course}。取消後名額會釋出，{b.paymentSource === 'WALLET' ? '點數' : '堂數'}會退回你的{b.paymentSource === 'WALLET' ? '帳戶' : '方案'}。
          </span>
          <form
            className="cancel-confirm"
            onSubmit={(e) => {
              e.preventDefault();
              if (cancelStep === 'ask') setCancelStep('confirm');
              else void doCancel();
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 6 }}
          >
            {cancelStep === 'confirm' && (
              <label className="cancel-reveal" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 14 }}>請輸入「<b>{CANCEL_PHRASE}</b>」以確認取消</span>
                <input
                  className="cancel-confirm-input"
                  autoFocus
                  autoComplete="off"
                  enterKeyHint="done"
                  placeholder={CANCEL_PHRASE}
                  value={cancelTyped}
                  onChange={(e) => setCancelTyped(e.target.value)}
                  disabled={cancelBusy}
                  style={{ height: 50, padding: '0 18px', borderRadius: 999, border: `1px solid ${cancelOk ? 'var(--danger)' : 'var(--line)'}`, background: 'var(--card)', outline: 'none', fontSize: 16 }}
                />
              </label>
            )}
            {/* two separate buttons: keeping is the easy, prominent choice; cancelling sits apart below it */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 4 }}>
              <button type="button" className="press" onClick={() => setCancelId(null)} disabled={cancelBusy} style={{ height: 56, borderRadius: 999, background: 'var(--accent)', color: 'var(--onAccent)', fontWeight: 500 }}>
                保留這堂課
              </button>
              {cancelStep === 'ask' ? (
                <button type="submit" className="press cancel-ask-btn" style={{ height: 52, borderRadius: 999, border: '1px solid var(--danger)', color: 'var(--danger)', fontWeight: 500 }}>
                  取消預約
                </button>
              ) : (
                <button type="submit" className="press" disabled={cancelBusy || !cancelOk} style={{ height: 52, borderRadius: 999, background: 'var(--danger)', color: isDark ? '#40250F' : '#FFFFFF', fontWeight: 500, opacity: cancelOk ? 1 : 0.4 }}>
                  {cancelBusy ? '取消中…' : '確定取消'}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    );
  }
}

/** <img> that renders `fallback` when there is no src or the file fails to load. Remount it (key) per subject. */
function Photo({ src, alt, className, fallback = null }: { src?: string | null; alt: string; className?: string; fallback?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <>{fallback}</>;
  return <img src={src} alt={alt} className={className} decoding="async" onError={() => setBroken(true)} />;
}

function CoachAvatar({ name, src, size = 44, on = false }: { name: string; src?: string | null; size?: number; on?: boolean }) {
  return (
    <span
      className="serif avatar"
      aria-hidden="true"
      style={{ width: size, height: size, overflow: 'hidden', fontSize: Math.round(size * 0.42), fontWeight: 700, background: on ? 'var(--onAccent)' : 'var(--soft)', color: on ? 'var(--accent)' : 'var(--accentDeep)', boxShadow: on ? '0 0 0 2px var(--onAccent)' : 'none' }}
    >
      <Photo key={src ?? ''} src={src} alt="" className="avatar-img" fallback={name.charAt(0)} />
    </span>
  );
}

function EntryRow({ name, radius, icon, title, sub, badge, onClick }: { name: string; radius: string; icon: ReactNode; title: string; sub: string; badge?: number; onClick: () => void }) {
  return (
    <button className={`press list-row entry-row ${name}`} onClick={onClick} style={{ borderRadius: radius, height: 62 }} aria-label={badge ? `${title}，${sub}` : undefined}>
      <span className="avatar entry-avatar">
        {icon}
        {badge ? <span className="entry-avatar-badge" aria-hidden="true">{badge > 99 ? '99+' : badge}</span> : null}
      </span>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 16, fontWeight: 500 }}>{title}</span>
        <span className="muted" style={{ fontSize: 13 }}>{sub}</span>
      </span>
      <IconChevron style={{ color: 'var(--muted)' }} />
    </button>
  );
}

function MethodCard({ name, radius, icon, title, sub, onClick }: { name: string; radius: string; icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button className={`press method-card ${name}`} onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '22px 20px', borderRadius: radius, background: 'var(--card)', textAlign: 'left' }}>
      <span style={{ width: 52, height: 52, borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--soft)', color: 'var(--accentDeep)', flex: '0 0 auto' }}>{icon}</span>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="serif" style={{ fontSize: 19, fontWeight: 700 }}>{title}</span>
        <span className="muted" style={{ fontSize: 13 }}>{sub}</span>
      </span>
      <IconChevron style={{ color: 'var(--muted)' }} />
    </button>
  );
}

function InfoRow({ icon, label, value, sub, action, warn, last, className }: { icon: ReactNode; label: string; value: string; sub?: string; action?: ReactNode; warn?: boolean; last?: boolean; className?: string }) {
  return (
    <div className={className} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px', borderBottom: last ? 'none' : '1px solid var(--lineSoft)' }}>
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

/** (re)start the one-shot `.attn` animation on an element (see globals.css) */
function attention(el: HTMLElement) {
  el.classList.remove('attn');
  void el.offsetWidth; // restart the animation even if it's mid-flight
  el.classList.add('attn');
  const done = (e: AnimationEvent) => {
    if (e.target !== el) return; // ignore children's animations bubbling up
    el.classList.remove('attn');
    el.removeEventListener('animationend', done);
  };
  el.addEventListener('animationend', done);
}

/**
 * Featured carousel hint: while it sits untouched at the start for 3s, the cards glide left and
 * spring back, once every 5s (CSS `.featured-carousel.nudge`). Any touch, wheel or scroll stops it and
 * restarts the 3s wait; once scrolled away from the start it stays still.
 */
function idleNudge(el: HTMLDivElement | null) {
  if (!el) return;
  let timer = 0;
  const wake = () => {
    el.classList.remove('nudge');
    clearTimeout(timer);
    timer = window.setTimeout(() => el.scrollLeft <= 2 && el.classList.add('nudge'), 3000);
  };
  const events = ['pointerdown', 'touchstart', 'wheel', 'scroll'] as const;
  events.forEach((e) => el.addEventListener(e, wake, { passive: true }));
  wake();
  return () => {
    clearTimeout(timer);
    events.forEach((e) => el.removeEventListener(e, wake));
  };
}
