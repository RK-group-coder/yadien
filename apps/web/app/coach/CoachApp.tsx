'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import SearchSelect from '../components/SearchSelect';
import { IconCalendar, IconGroup, IconClass, IconPerson, IconChevron, IconBack, IconClose, IconReceipt, IconSearch, IconPin, IconClock } from '../member/icons';
import { addDaysTo, daysInMonth, fmtDate, fmtYmd, lastDayOfMonth, localDateOf, localTimeOf, money, monthStart, weekdayOf, coachTypeLabel } from '../member/format';
import { createCoachApi, type CoachApiConfig, type CoachMe, type CoachSessions, type CoachSession, type CoachStudents, type CoachStudent, type CoachPayroll } from './coachApi';

const tabs = [
  { id: 'calendar', label: '行事曆', icon: IconCalendar }, { id: 'students', label: '學員', icon: IconGroup },
  { id: 'records', label: '課程紀錄', icon: IconClass }, { id: 'settings', label: '個人', icon: IconPerson },
] as const;
type Tab = typeof tabs[number]['id'];
const validTab = (v?: string | null): Tab => tabs.some(t => t.id === v) ? v as Tab : 'calendar';
const attendance = { BOOKED: '已預約', REDEEMED: '已核銷', CANCELLED: '已取消' };
const safeError = (e: unknown) => e instanceof Error ? e.message : '連線失敗，請稍後再試。';

function MonthPicker({ value, onChange, label = '月份' }: { value: string; onChange: (month: string) => void; label?: string }) {
  return <div className="coach-month-picker" data-form-flow="off">
    <button aria-label={`上一個${label}`} disabled={value <= '2000-01'} onClick={() => onChange(monthStart(`${value}-01`, -1).slice(0, 7))}><IconBack size={19} /></button>
    <label><span className="sr-only">{label}</span><input aria-label={label} type="month" value={value} min="2000-01" max="2100-12" onChange={e => { const next = e.target.value; if (/^\d{4}-(0[1-9]|1[0-2])$/.test(next) && next >= '2000-01' && next <= '2100-12') onChange(next); }} /></label>
    <button aria-label={`下一個${label}`} disabled={value >= '2100-12'} onClick={() => onChange(monthStart(`${value}-01`, 1).slice(0, 7))}><IconChevron size={19} /></button>
  </div>;
}
function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="coach-empty"><IconClass size={28} /><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}
function Problem({ message, retry }: { message: string; retry: () => void }) {
  return <div className="coach-problem" role="alert"><p>{message}</p><button className="coach-button" onClick={retry}>重新載入</button></div>;
}
function Loading() { return <div className="coach-loading" role="status">正在整理你的課程…</div>; }
function SessionCard({ session, tz, onClick, showDate = false }: { session: CoachSession; tz: string; onClick: () => void; showDate?: boolean }) {
  const ended = new Date(session.startAt).getTime() + session.minutes * 60000 <= Date.now();
  const status = session.status === 'CANCELLED' ? '已停課' : ended ? '已結束' : new Date(session.startAt).getTime() <= Date.now() ? '授課中' : '已排課';
  const checked = session.bookings.filter(b => b.status === 'REDEEMED').length;
  return <button className={`coach-session ${session.status === 'CANCELLED' ? 'is-cancelled' : ''}`} onClick={onClick}>
    <span className="coach-session-time"><strong>{localTimeOf(session.startAt, tz)}</strong><small>{showDate ? localDateOf(session.startAt, tz).slice(5).replace('-', '/') : `${session.minutes} 分鐘`}</small></span>
    <span className="coach-session-copy"><span className="coach-kicker">{session.category.name} · {session.courseType === 'PRIVATE' ? '私人課程' : '團體課程'}</span><strong>{session.course}</strong><span>{session.room.name} · {ended ? `核銷 ${checked} 人` : `預約 ${session.bookedCount} 人`}</span></span>
    <span className="coach-session-end"><span className={`coach-tag ${ended ? 'is-muted' : ''}`}>{status}</span><IconChevron size={16} /></span>
  </button>;
}

/** Center-crops to the target ratio and re-encodes as JPEG, so phone photos stay well under the 2 MB upload limit. */
async function prepareImage(file: File, width: number, height: number): Promise<string> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) throw new Error('請選擇 JPEG、PNG 或 WebP 照片。');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('無法讀取這張照片，請改用 JPEG 或 PNG。'); });
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, (width - bitmap.width * scale) / 2, (height - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
  bitmap.close();
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.88));
  if (!blob) throw new Error('照片處理失敗，請再試一次。');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function PhotoUploader({ me, api, onChange }: { me: CoachMe; api: ReturnType<typeof createCoachApi>; onChange: (patch: Partial<CoachMe['coach']>) => void }) {
  const [busy, setBusy] = useState<'avatar' | 'photo' | null>(null), [message, setMessage] = useState('');
  async function pick(kind: 'avatar' | 'photo', file?: File) {
    if (!file) return;
    setBusy(kind); setMessage('');
    try {
      const base64 = await prepareImage(file, kind === 'avatar' ? 512 : 800, kind === 'avatar' ? 512 : 1200);
      const { url } = await api.uploadPhoto(kind, base64);
      onChange(kind === 'avatar' ? { avatarUrl: url } : { photoUrl: url });
      setMessage(kind === 'avatar' ? '大頭貼已更新。' : '形象照已更新。');
    } catch (e) { setMessage(safeError(e)); } finally { setBusy(null); }
  }
  const slot = (kind: 'avatar' | 'photo', title: string, hint: string, src: string | null) => <div className={`coach-photo-slot is-${kind}`}>
    <div className="coach-photo-preview">{src ? <img src={src} alt={`${me.coach.name}的${title}`} /> : <span>{me.coach.name.slice(0, 1)}</span>}</div>
    <strong>{title}</strong><small>{hint}</small>
    <label className={`coach-button ${busy ? 'is-disabled' : ''}`}>{busy === kind ? '上傳中…' : src ? '更換照片' : '上傳照片'}
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!busy} onChange={e => { void pick(kind, e.target.files?.[0]); e.target.value = ''; }} hidden />
    </label>
  </div>;
  return <section className="coach-panel coach-photos"><h2>我的照片</h2>
    <div className="coach-photo-grid">{slot('avatar', '大頭貼', '正方形，用於課表與名單', me.coach.avatarUrl)}{slot('photo', '形象照', '直式 2:3 全身或半身，用於教練介紹', me.coach.photoUrl)}</div>
    <p className="coach-footnote" role="status">{message || '上傳後會自動裁成適合的比例；會員端與櫃台會立即看到新照片。'}</p>
  </section>;
}

export default function CoachApp({ initialTab, development, ...cfg }: CoachApiConfig & { initialTab?: string; development: boolean }) {
  const [tab, setTab] = useState<Tab>(validTab(initialTab));
  const [branchId, setBranchId] = useState(cfg.branchId);
  const api = useMemo(() => createCoachApi({ ...cfg, branchId }), [cfg.apiUrl, cfg.tenantId, cfg.staffId, branchId]);
  const [me, setMe] = useState<CoachMe | null>(null), [meError, setMeError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const tz = me?.branches.find(b => b.id === branchId)?.timezone ?? 'Asia/Taipei';
  const today = localDateOf(new Date(), tz);
  const [date, setDate] = useState(() => localDateOf(new Date(), 'Asia/Taipei'));
  const month = date.slice(0, 7);
  const [sessions, setSessions] = useState<CoachSessions | null>(null), [sessionsError, setSessionsError] = useState('');
  const [students, setStudents] = useState<CoachStudents | null>(null), [studentsError, setStudentsError] = useState('');
  const [query, setQuery] = useState(''), [recordFilter, setRecordFilter] = useState('all');
  const [selectedSession, setSelectedSession] = useState<CoachSession | null>(null), [selectedStudent, setSelectedStudent] = useState<CoachStudent | null>(null);
  const [earnings, setEarnings] = useState(false), [payMonth, setPayMonth] = useState(today.slice(0, 7));
  const [payroll, setPayroll] = useState<CoachPayroll | null>(null), [payrollError, setPayrollError] = useState('');
  const [theme, setTheme] = useState('light'), [compact, setCompact] = useState(false), [notice, setNotice] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), content = useRef<HTMLElement>(null);
  const authorizedBranch = !!me?.branches.some(b => b.id === branchId);

  useEffect(() => {
    const ctrl = new AbortController(); setMeError(''); setMe(null);
    api.me(ctrl.signal).then(value => setMe(value)).catch(e => { if (!ctrl.signal.aborted) setMeError(safeError(e)); });
    return () => ctrl.abort();
  }, [api, refresh]);
  useEffect(() => {
    setSessions(null); setSessionsError('');
    if (!authorizedBranch) return;
    const ctrl = new AbortController();
    api.sessions(`${month}-01`, lastDayOfMonth(`${month}-01`), ctrl.signal).then(setSessions).catch(e => { if (!ctrl.signal.aborted) setSessionsError(safeError(e)); });
    return () => ctrl.abort();
  }, [api, authorizedBranch, month, refresh]);
  useEffect(() => {
    setStudents(null); setStudentsError('');
    if (!authorizedBranch) return;
    const ctrl = new AbortController();
    api.students(ctrl.signal).then(setStudents).catch(e => { if (!ctrl.signal.aborted) setStudentsError(safeError(e)); });
    return () => ctrl.abort();
  }, [api, authorizedBranch, refresh]);
  useEffect(() => {
    setPayroll(null); setPayrollError('');
    if (!authorizedBranch || !earnings) return;
    const ctrl = new AbortController();
    api.payroll(payMonth, ctrl.signal).then(setPayroll).catch(e => { if (!ctrl.signal.aborted) setPayrollError(safeError(e)); });
    return () => ctrl.abort();
  }, [api, authorizedBranch, earnings, payMonth, refresh]);
  useEffect(() => {
    const pop = () => { setTab(validTab(new URLSearchParams(location.search).get('tab'))); setEarnings(false); };
    window.addEventListener('popstate', pop);
    try { setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'); setCompact(localStorage.getItem(`athens.coach.compact.${cfg.staffId}`) === 'true'); } catch { /* Keep usable defaults. */ }
    return () => window.removeEventListener('popstate', pop);
  }, [cfg.staffId]);
  useEffect(() => {
    const el = dialog.current;
    if (selectedSession || selectedStudent) { if (el && !el.open) el.showModal(); }
    else el?.close();
  }, [selectedSession, selectedStudent]);
  function navigate(next: Tab) {
    setTab(next); setEarnings(false); setNotice('');
    const url = new URL(location.href); url.searchParams.set('tab', next); history.pushState(null, '', url);
    content.current?.scrollTo({ top: 0, behavior: 'instant' });
  }
  function changeBranch(next: string) {
    setBranchId(next); setSelectedSession(null); setSelectedStudent(null);
    const url = new URL(location.href); url.searchParams.set('branch', next); history.replaceState(null, '', url);
  }
  function setPreference(kind: 'theme' | 'compact', value: string) {
    setNotice('');
    if (kind === 'theme') { setTheme(value); document.documentElement.dataset.theme = value; }
    else setCompact(value === 'true');
    try { localStorage.setItem(kind === 'theme' ? 'athens.theme' : `athens.coach.compact.${cfg.staffId}`, kind === 'theme' ? JSON.stringify(value) : value); setNotice('顯示偏好已儲存在此裝置。'); }
    catch { setNotice('已套用；此瀏覽器無法儲存設定，關閉後將還原。'); }
  }
  const sessionsByDay = useMemo(() => {
    const grouped = new Map<string, CoachSession[]>();
    for (const session of sessions?.sessions ?? []) {
      const key = localDateOf(session.startAt, tz);
      grouped.set(key, [...(grouped.get(key) ?? []), session]);
    }
    return grouped;
  }, [sessions, tz]);
  const daySessions = sessionsByDay.get(date) ?? [];
  const monthSessions = sessions?.sessions ?? [];
  const activeMonthSessions = monthSessions.filter(s => s.status !== 'CANCELLED');
  const scheduledHours = activeMonthSessions.reduce((sum, s) => sum + s.minutes, 0) / 60;
  const learners = students?.students.filter(s => `${s.name} ${s.phone}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) ?? [];
  const records = monthSessions.filter(s => new Date(s.startAt).getTime() + s.minutes * 60000 <= Date.now()).filter(s => recordFilter === 'all' || (recordFilter === 'cancelled' ? s.status === 'CANCELLED' : s.status !== 'CANCELLED')).sort((a, b) => b.startAt.localeCompare(a.startAt));
  const days = Array.from({ length: daysInMonth(`${month}-01`) }, (_, i) => addDaysTo(`${month}-01`, i));
  const retry = () => setRefresh(r => r + 1);
  const closeDetail = () => { setSelectedSession(null); setSelectedStudent(null); };
  const summary = payroll?.settlement ?? payroll?.preview;
  const payTimezone = payroll?.settlement?.timezone ?? payroll?.timezone ?? tz;
  const perSessionLabel = payroll?.settlement ? money(payroll.settlement.perSession) : payroll?.rule ? money(payroll.rule.perSession) : '未設定';
  const perAttendeeLabel = payroll?.settlement ? money(payroll.settlement.perAttendee) : payroll?.rule ? money(payroll.rule.perAttendee) : '未設定';

  return <div className={`coach-app${compact ? ' is-compact' : ''}`}>
    <header className="coach-header">
      <a className="coach-brand" href="/workspaces" aria-label="返回角色工作區"><span className="coach-brand-mark" /><span>ATHENS<small>COACH STUDIO</small></span></a>
      <div className="coach-header-right">{me && <span className="coach-header-name">{me.coach.name}</span>}<button className="coach-avatar" aria-label="開啟個人設定" onClick={() => navigate('settings')}>{me?.coach.name.slice(0, 1) || <IconPerson size={20} />}</button></div>
    </header>
    <main ref={content} className="coach-content">
      {meError ? <Problem message={meError} retry={retry} /> : !me ? <Loading /> : !authorizedBranch ? <Empty title="無法存取此分館">此教練沒有目前分館的授課權限。<br /><a href="/workspaces">返回工作區</a></Empty> : <>
        <div className="coach-branch-line"><span><IconPin size={15} />{me.branches.find(b => b.id === branchId)?.name}</span>{me.branches.length > 1 && <SearchSelect aria-label="切換分館" value={branchId} onChange={e => changeBranch(e.target.value)}>{me.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</SearchSelect>}<button onClick={retry} aria-label="重新整理教練資料">更新資料 ↻</button></div>

        {tab === 'calendar' && <>
          <section className="coach-hero"><span className="coach-kicker">YOUR DAILY RHYTHM</span><h1>每一堂課，<br />都從用心準備開始。</h1><p>{me.coach.name}，這裡是你的授課日程。</p><div className="coach-hero-stats"><span><strong>{sessions ? activeMonthSessions.length : '—'}</strong>{Number(month.slice(-2))} 月排課</span><span><strong>{students ? students.students.length : '—'}</strong>授課學員</span><span><strong>{sessions ? Number(scheduledHours.toFixed(1)) : '—'}</strong>排課時數</span></div></section>
          <div className="coach-calendar-layout"><section className="coach-panel coach-calendar"><div className="coach-section-head"><h2>授課行事曆</h2><button className="coach-text-button" onClick={() => setDate(today)}>今天</button></div><MonthPicker value={month} onChange={m => setDate(`${m}-01`)} />
            <div className="coach-week-labels">{Array.from('日一二三四五六').map(d => <span key={d}>{d}</span>)}</div>
            <div className="coach-date-grid">
              {Array.from({ length: weekdayOf(`${month}-01`) }, (_, i) => <span key={`blank${i}`} />)}
              {days.map(d => {
                const n = (sessionsByDay.get(d) ?? []).filter(s => s.status !== 'CANCELLED').length;
                return <button key={d} aria-label={`${fmtDate(d)}，${n} 堂課`} aria-pressed={d === date} aria-current={d === today ? 'date' : undefined} className={`${d === date ? 'is-selected' : ''} ${d === today ? 'is-today' : ''}`} onClick={() => setDate(d)}><span>{Number(d.slice(-2))}</span><i className={n ? 'has-sessions' : ''} /></button>;
              })}
            </div><p className="coach-calendar-note"><i /> 圓點代表當天有排課 · {tz}</p>
          </section><section className="coach-agenda"><div className="coach-section-head"><h2>{fmtDate(date)}</h2><span>{daySessions.length} 堂</span></div>{sessionsError ? <Problem message={sessionsError} retry={retry} /> : !sessions ? <Loading /> : !daySessions.length ? <Empty title="這天沒有安排課程">保留一點空間，準備下一次精彩的授課。</Empty> : <div className="coach-session-list">{daySessions.map(s => <SessionCard key={s.id} session={s} tz={tz} onClick={() => setSelectedSession(s)} />)}</div>}</section></div>
        </>}

        {tab === 'students' && <>
          <div className="coach-page-heading"><span className="coach-kicker">PEOPLE, NOT NUMBERS</span><h1>我的學員</h1><p>熟悉每位學員，延續每一次進步。</p></div>
          <label className="coach-search"><IconSearch size={19} /><input type="search" aria-label="搜尋我的學員" placeholder="搜尋學員姓名或電話末碼" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <div className="coach-section-head"><span>僅顯示曾預約你課程的學員</span><strong>{learners.length} 位</strong></div>
          {studentsError ? <Problem message={studentsError} retry={retry} /> : !students ? <Loading /> : !learners.length ? <Empty title={query ? '沒有符合的學員' : '目前尚無授課學員'}>{query ? '換個姓名或電話末碼試試看。' : '學員預約你的課程後，會出現在這裡。'}</Empty> : <div className="coach-student-grid">{learners.map(s => <button key={s.id} className="coach-student-card" onClick={() => setSelectedStudent(s)}><span className="coach-student-avatar">{s.name.slice(0, 1)}</span><span className="coach-student-copy"><strong>{s.name}</strong><span>{s.phone || '未提供電話'} · 已核銷 {s.attendedCount} 堂</span><small>{s.nextSessionAt ? `下次上課 ${fmtYmd(localDateOf(s.nextSessionAt, tz))}` : s.lastSessionAt ? `最近上課 ${fmtYmd(localDateOf(s.lastSessionAt, tz))}` : '尚無已結束課程'}</small></span><IconChevron size={18} /></button>)}</div>}
        </>}

        {tab === 'records' && <>
          <div className="coach-page-heading"><span className="coach-kicker">EVERY SESSION COUNTS</span><h1>課程紀錄</h1><p>檢視已結束的授課與實際核銷名單。</p></div>
          <div className="coach-record-toolbar"><MonthPicker value={month} onChange={m => setDate(`${m}-01`)} label="紀錄月份" /><SearchSelect aria-label="課程紀錄狀態" value={recordFilter} onChange={e => setRecordFilter(e.target.value)}><option value="all">全部紀錄</option><option value="completed">已結束課程</option><option value="cancelled">已停課</option></SearchSelect></div>
          <div className="coach-inline-stats"><span><strong>{records.length}</strong>堂課程</span><span><strong>{records.filter(s => s.status !== 'CANCELLED').reduce((sum, s) => sum + s.bookings.filter(b => b.status === 'REDEEMED').length, 0)}</strong>人次核銷</span></div>
          {sessionsError ? <Problem message={sessionsError} retry={retry} /> : !sessions ? <Loading /> : !records.length ? <Empty title="這個月份尚無課程紀錄">已結束的課程會依日期列在這裡。</Empty> : <div className="coach-session-list">{records.map(s => <SessionCard key={s.id} session={s} tz={tz} onClick={() => setSelectedSession(s)} showDate />)}</div>}
          <p className="coach-footnote">核銷由現有櫃台流程處理；未核銷不自動視為缺席。此頁不修改課表或會員財務資料。</p>
        </>}

        {tab === 'settings' && !earnings && <>
          <div className="coach-page-heading"><span className="coach-kicker">YOUR COACH PROFILE</span><h1>個人設定</h1></div>
          <section className="coach-profile"><div className="coach-profile-avatar">{me.coach.avatarUrl ? <img src={me.coach.avatarUrl} alt="" /> : me.coach.name.slice(0, 1)}</div><div><h2>{me.coach.name}</h2><p>{coachTypeLabel(me.coach.type)} · {me.tenantName}</p><div className="coach-chips">{me.coach.categories.map(c => <span key={c.id}>{c.name}</span>)}</div></div></section>
          <PhotoUploader me={me} api={api} onChange={patch => setMe(m => m && { ...m, coach: { ...m.coach, ...patch } })} />
          <button className="coach-earnings-entry" onClick={() => setEarnings(true)}><span className="coach-earnings-icon"><IconReceipt size={27} /></span><span><strong>課費與薪資</strong><small>本月預估 · 月底結算明細</small></span><IconChevron /></button>
          <section className="coach-panel coach-preferences"><h2>顯示偏好</h2><fieldset><legend>介面色調</legend><div className="coach-choice-row">{[{ value: 'light', label: '暖色淺底' }, { value: 'dark', label: '深色模式' }].map(o => <button key={o.value} type="button" aria-pressed={theme === o.value} onClick={() => setPreference('theme', o.value)}>{o.label}</button>)}</div></fieldset><fieldset><legend>列表密度</legend><div className="coach-choice-row"><button aria-pressed={!compact} onClick={() => setPreference('compact', 'false')}>舒適</button><button aria-pressed={compact} onClick={() => setPreference('compact', 'true')}>緊湊</button></div></fieldset><p role="status">{notice || '顯示設定僅儲存在此裝置，不影響其他教練。'}</p></section>
          <section className="coach-panel coach-account-details"><h2>授課資料</h2><dl><div><dt>授課分館</dt><dd>{me.branches.map(b => b.name).join('、')}</dd></div><div><dt>資料管理</dt><dd>姓名、身份與授課類別由主管維護</dd></div></dl></section>
          <a className="coach-workspace-link" href="/workspaces">返回角色工作區 <IconChevron size={17} /></a>{development && <p className="coach-footnote">本機開發身份；正式上線前需接入正式登入驗證。</p>}
        </>}

        {tab === 'settings' && earnings && <>
          <button className="coach-back-link" onClick={() => setEarnings(false)}><IconBack size={16} />個人設定</button><div className="coach-page-heading"><span className="coach-kicker">MONTHLY STATEMENT</span><h1>課費與薪資</h1><p>只呈現你的課費；結算由主管確認。</p></div>
          <MonthPicker value={payMonth} onChange={setPayMonth} label="結算月份" />
          {payrollError ? <Problem message={payrollError} retry={retry} /> : !payroll || !summary ? <Loading /> : <>
            <section className="coach-pay-summary"><span>{payroll.settlement ? '主管已確認結算' : payroll.configured ? '待主管確認 · 預估應計' : '薪資規則尚未設定'}</span><strong>{payroll.configured || payroll.settlement ? money(summary.total) : '待設定'}</strong><small>{payMonth.replace('-', ' / ')} · {payroll.settlement ? '已封存結算明細，非付款完成通知' : '金額依核銷資料與現行規則試算，並非正式薪資單'}</small></section>
            <section className="coach-panel coach-pay-lines">
              <h2>計算明細</h2>
              <dl>
                <div><dt>本館每月固定金額</dt><dd>{payroll.configured || payroll.settlement ? money(summary.baseSalary) : '—'}</dd></div>
                <div><dt>授課費 <small>{summary.sessionCount} 堂 × {perSessionLabel}</small></dt><dd>{payroll.configured || payroll.settlement ? money(summary.sessionAmount) : '—'}</dd></div>
                <div><dt>核銷人次費 <small>{summary.attendeeCount} 人次 × {perAttendeeLabel}</small></dt><dd>{payroll.configured || payroll.settlement ? money(summary.attendeeAmount) : '—'}</dd></div>
                <div className="is-total"><dt>應計合計</dt><dd>{payroll.configured || payroll.settlement ? money(summary.total) : '待主管設定'}</dd></div>
              </dl>
            </section>
            <div className="coach-pay-policy"><h3>{payroll.settlement ? '本次封存的結算規則' : '本版結算方式'}</h3><p>{payroll.settlement?.policy ?? payroll.policy}</p><p>跨館基本金額請與主管核對，避免重複計列；此頁並非付款完成通知。</p><small>資料截止：{fmtYmd(localDateOf(summary.cutoffAt, payTimezone))} {localTimeOf(summary.cutoffAt, payTimezone)}{payroll.settlement && ` · 確認日 ${fmtYmd(localDateOf(payroll.settlement.finalizedAt, payTimezone))}`}</small></div>
          </>}
        </>}
      </>}
    </main>
    <nav className="coach-nav" aria-label="教練主導覽">{tabs.map(t => <button key={t.id} onClick={() => navigate(t.id)} aria-current={tab === t.id ? 'page' : undefined}><span><t.icon size={23} /></span><small>{t.label}</small></button>)}</nav>
    <dialog ref={dialog} className="coach-detail" onClose={closeDetail} onCancel={closeDetail} onClick={e => { if (e.target === e.currentTarget) closeDetail(); }} aria-labelledby="coach-detail-title">
      <div className="coach-detail-inner"><div className="coach-detail-head"><span className="coach-kicker">{selectedSession ? 'SESSION DETAILS' : 'STUDENT PROFILE'}</span><button onClick={closeDetail} autoFocus aria-label="關閉詳細資料"><IconClose size={20} /></button></div>
        {selectedSession && <><h2 id="coach-detail-title">{selectedSession.course}</h2><div className="coach-detail-meta"><span><IconCalendar size={17} />{fmtDate(localDateOf(selectedSession.startAt, tz))}</span><span><IconClock size={17} />{localTimeOf(selectedSession.startAt, tz)} · {selectedSession.minutes} 分鐘</span><span><IconPin size={17} />{selectedSession.room.name}</span></div><h3>本堂學員名單</h3><p className="coach-footnote">電話已遮罩；取消預約保留於紀錄供核對。</p>{!selectedSession.bookings.length ? <Empty title="尚無預約學員" /> : selectedSession.bookings.map(b => <div className="coach-detail-row" key={b.id}><span><strong>{b.member.name}</strong><small>{b.member.phone}</small></span><span className={`coach-tag ${b.status === 'CANCELLED' ? 'is-muted' : ''}`}>{attendance[b.status]}</span></div>)}</>}
        {selectedStudent && <>
          <h2 id="coach-detail-title">{selectedStudent.name}</h2>
          <p className="coach-student-phone">{selectedStudent.phone || '未提供電話'}</p>
          <div className="coach-inline-stats"><span><strong>{selectedStudent.attendedCount}</strong>堂已核銷</span><span><strong>{selectedStudent.bookedCount}</strong>筆預約</span></div>
          <h3>與你的授課紀錄</h3><p className="coach-footnote">依課程日期顯示最近 30 筆預約（包含未來排課）。</p>
          {selectedStudent.history.map(h => <div className="coach-detail-row" key={h.bookingId}><span><strong>{h.course}</strong><small>{fmtYmd(localDateOf(h.startAt, tz))} · {localTimeOf(h.startAt, tz)}</small></span><span className="coach-tag">{h.sessionStatus === 'CANCELLED' ? '已停課' : attendance[h.status]}</span></div>)}
          <p className="coach-footnote">不包含其他教練課程、行政備註或會員財務資料。</p>
        </>}
      </div>
    </dialog>
  </div>;
}
