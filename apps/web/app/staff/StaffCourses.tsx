'use client';
import SearchSelect from "../components/SearchSelect";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { errorMessage } from '../member/errors';
import { addDaysTo, coachTypeLabel, fmtDate, fmtShort, localDateOf, localTimeOf, weekdayLabel, weekdayOf } from '../member/format';
import { IconBack, IconChevron, IconPlus } from '../member/icons';
import type { AdminCourse, BookingRules, CoachInput, CoachList, CourseCatalog, CourseInput, RuleKey, Schedule, ScheduleSession, StaffApi } from './staffApi';

/**
 * 課程管理 tab: 週課表 (weekly schedule, click an empty slot to schedule, click a class to edit),
 * 課程項目 (course catalogue) and 預約規則 (booking window / cancel deadline).
 */
export interface StaffCoursesProps {
  api: StaffApi;
  tz: string;
  today: string;
  flash: (msg: string, error?: boolean) => void;
  view: View;
  onViewChange: (view: View) => void;
}

type View = 'week' | 'courses' | 'coaches' | 'rules';
type Span = 1 | 3 | 7;
type Kind = 'ALL' | 'GROUP' | 'PRIVATE';
const START_H = 6;
const END_H = 23;
const ROW_PX = 64;
const PALETTE = 4; // category colours cycle through .cat-0 … .cat-3
const SKIP_REASON: Record<string, string> = { COACH_BUSY: '教練已有課', ROOM_BUSY: '教室已有課', IN_PAST: '時間已過' };

const hhmm = (h: number, m = 0) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
const nextHour = () => hhmm(Math.min(22, new Date().getHours() + 1));

type RepeatMode = 'once' | 'same' | 'days';
interface SchedForm { courseId: string; coachId: string; roomId: string; date: string; time: string; minutes: number; capacity: number; minSize: number; repeatMode: RepeatMode; repeatWeeks: number; weekdays: number[] }
interface EditForm { coachId: string; roomId: string; capacity: number; minSize: number; date: string; time: string; minutes: number }

export default function StaffCourses({ api, tz, today, flash, view, onViewChange }: StaffCoursesProps) {
  const [catalog, setCatalog] = useState<CourseCatalog | null>(null);
  const [week, setWeek] = useState(today); // first day shown
  const [span, setSpan] = useState<Span>(7);
  const [kind, setKind] = useState<Kind>('ALL');
  const [sched, setSched] = useState<Schedule | null>(null);
  const [form, setForm] = useState<SchedForm | null>(null);
  const [edit, setEdit] = useState<{ s: ScheduleSession; f: EditForm } | null>(null);
  const [busy, setBusy] = useState(false);
  const resizeRef = useRef<{ id: string; pointerId: number; startY: number; originalMinutes: number; minutes: number } | null>(null);
  const [resizePreview, setResizePreview] = useState<{ id: string; minutes: number } | null>(null);

  const loadCatalog = useCallback(async () => {
    try {
      setCatalog(await api.courses());
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  const loadWeek = useCallback(async () => {
    try {
      setSched(await api.schedule(week, span));
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, week, span, flash]);
  useEffect(() => void loadCatalog(), [loadCatalog]);
  useEffect(() => {
    setSched(null);
    void loadWeek();
  }, [loadWeek]);

  const courses = useMemo(() => catalog?.categories.flatMap((c) => c.courses.map((k) => ({ ...k, categoryId: c.id, categoryName: c.name }))) ?? [], [catalog]);
  const catIndex = useMemo(() => new Map(catalog?.categories.map((c, i) => [c.id, i % PALETTE]) ?? []), [catalog]);
  const canEdit = !!catalog?.canEdit;

  return (
    <div className="staff-board crs">
      <div className="ins-head">
        <div className="ins-seg" role="tablist" aria-label="課程管理">
          {([['week', '課表'], ['courses', '課程項目'], ['coaches', '教練'], ['rules', '預約規則']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={`press${view === k ? ' on' : ''}`} onClick={() => onViewChange(k)}>{l}</button>
          ))}
        </div>
        {view === 'week' && (
          <>
            <div className="staff-day" role="group" aria-label="週">
              <button className="press staff-day-btn" onClick={() => setWeek(addDaysTo(week, -span))} aria-label="往前"><IconBack size={18} /></button>
              <button className="press staff-day-label" onClick={() => setWeek(today)}>
                {span === 1 ? fmtDate(week) : `${fmtShort(week)} – ${fmtShort(addDaysTo(week, span - 1))}`}{week === today && span > 1 ? '（今天起）' : ''}
              </button>
              <button className="press staff-day-btn" onClick={() => setWeek(addDaysTo(week, span))} aria-label="往後"><IconChevron size={18} /></button>
            </div>
            <div className="ins-seg crs-mini" role="group" aria-label="檢視天數">
              {([[1, '日'], [3, '三天'], [7, '週']] as const).map(([n, l]) => (
                <button key={n} aria-pressed={span === n} className={`press${span === n ? ' on' : ''}`} onClick={() => setSpan(n)}>{l}</button>
              ))}
            </div>
            <div className="ins-seg crs-mini" role="group" aria-label="課程形式">
              {([['ALL', '全部'], ['GROUP', '團體課'], ['PRIVATE', '私人課']] as const).map(([k, l]) => (
                <button key={k} aria-pressed={kind === k} className={`press${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{l}</button>
              ))}
            </div>
            {canEdit && <button className="press staff-action strong crs-add" onClick={() => openSchedule(today < week ? week : today, nextHour())}><IconPlus size={16} /> 排課</button>}
            <div className="crs-legend">
              {catalog?.categories.map((c) => <span key={c.id}><i className={`sw cat-${catIndex.get(c.id)}`} />{c.name}</span>)}
            </div>
          </>
        )}
      </div>
      {view === 'week' && renderWeek()}
      {view === 'courses' && (catalog ? <CourseCatalogView api={api} catalog={catalog} catIndex={catIndex} flash={flash} reload={loadCatalog} /> : <div className="skeleton" style={{ height: 320, borderRadius: 20 }} />)}
      {view === 'coaches' && <CoachesView api={api} flash={flash} onChange={() => void Promise.all([loadCatalog(), loadWeek()])} />}
      {view === 'rules' && <RulesView api={api} canEdit={canEdit} flash={flash} />}
      {form && renderScheduleSheet(form)}
      {edit && renderEditSheet()}
    </div>
  );

  // ---------- 週課表 ----------
  function renderWeek() {
    if (!sched || !catalog) return <div className="skeleton" style={{ height: 520, borderRadius: 20 }} />;
    const days = Array.from({ length: span }, (_, i) => addDaysTo(week, i));
    const shown = sched.sessions.filter((s) => kind === 'ALL' || s.course.type === kind);
    const byDay = new Map(days.map((d) => [d, [] as ScheduleSession[]]));
    for (const s of shown) byDay.get(localDateOf(s.startAt, tz))?.push(s);
    const nowMs = Date.now();
    const total = shown.filter((s) => s.status === 'NORMAL');
    const cols = { gridTemplateColumns: `58px repeat(${span}, minmax(${span === 7 ? 110 : 180}px, 1fr))` };
    const seats = total.reduce((n, s) => n + s.capacity, 0);
    const booked = total.reduce((n, s) => n + s.bookedCount, 0);
    return (
      <>
        <div className="crs-week-stats">
          <span><b className="serif">{total.length}</b>堂課</span>
          <span><b className="serif">{booked}</b>/ {seats} 位已預約</span>
          <span><b className="serif">{seats ? Math.round((booked / seats) * 100) : 0}%</b>預約率</span>
          <span><b className="serif">{total.filter((s) => s.bookedCount < s.minSize && new Date(s.startAt).getTime() > nowMs).length}</b>堂未達開課人數</span>
          <span><b className="serif">{total.filter((s) => s.originalCoach).length}</b>堂代課</span>
        </div>
        <div className="crs-week" style={{ ['--rows' as string]: END_H - START_H }}>
          <div className="crs-week-head" style={cols}>
            <span />
            {days.map((d) => (
              <span key={d} className={d === today ? 'today' : ''}>
                <small>{weekdayLabel(d)}</small>
                <b className="serif">{Number(d.slice(8))}</b>
              </span>
            ))}
          </div>
          <div className="crs-week-body" style={cols}>
            <div className="crs-hours">
              {Array.from({ length: END_H - START_H }, (_, i) => <span key={i} style={{ height: ROW_PX }}>{hhmm(START_H + i)}</span>)}
            </div>
            {days.map((d) => (
              <div key={d} className={`crs-day${d === today ? ' today' : ''}${d < today ? ' past' : ''}`}>
                {Array.from({ length: END_H - START_H }, (_, i) => (
                  <button
                    key={i}
                    className="crs-slot"
                    style={{ height: ROW_PX }}
                    aria-label={`${fmtDate(d)} ${hhmm(START_H + i)} 排課`}
                    disabled={!canEdit || d < today}
                    onClick={() => openSchedule(d, hhmm(START_H + i))}
                  />
                ))}
                {d === today && renderNowLine()}
                {byDay.get(d)!.map((s) => renderBlock(s, nowMs))}
              </div>
            ))}
          </div>
        </div>
      </>
    );
  }

  function renderNowLine() {
    const [h, m] = localTimeOf(new Date(), tz).split(':').map(Number);
    if (h < START_H || h >= END_H) return null;
    return <span className="crs-now" style={{ top: (h - START_H + m / 60) * ROW_PX }} aria-hidden="true" />;
  }

  function startResize(event: ReactPointerEvent<HTMLButtonElement>, session: ScheduleSession) {
    if (busy) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = { id: session.id, pointerId: event.pointerId, startY: event.clientY, originalMinutes: session.minutes, minutes: session.minutes };
    setResizePreview({ id: session.id, minutes: session.minutes });
  }

  function moveResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = resizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const minutes = Math.max(5, Math.min(600, Math.round((drag.originalMinutes + (event.clientY - drag.startY) * 60 / ROW_PX) / 5) * 5));
    if (minutes === drag.minutes) return;
    drag.minutes = minutes;
    setResizePreview({ id: drag.id, minutes });
  }

  async function finishResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = resizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.minutes === drag.originalMinutes) return setResizePreview(null);
    setBusy(true);
    try {
      await api.updateSession(drag.id, { minutes: drag.minutes });
      flash(`課程時長已調整為 ${drag.minutes} 分鐘`);
      await loadWeek();
    } catch (error) {
      flash(errorMessage(error), true);
    } finally {
      setResizePreview(null);
      setBusy(false);
    }
  }

  function renderBlock(s: ScheduleSession, nowMs: number) {
    const [h, m] = localTimeOf(s.startAt, tz).split(':').map(Number);
    const top = Math.max(0, (h - START_H + m / 60) * ROW_PX);
    const minutes = resizePreview?.id === s.id ? resizePreview.minutes : s.minutes;
    const height = Math.max(26, (minutes / 60) * ROW_PX - 3);
    const past = new Date(s.startAt).getTime() + s.minutes * 60_000 < nowMs;
    const full = s.bookedCount >= s.capacity;
    const short = !past && s.status === 'NORMAL' && s.bookedCount < s.minSize;
    const canResize = canEdit && !busy && s.status === 'NORMAL' && s.bookedCount === 0 && new Date(s.startAt).getTime() > nowMs;
    return (
      <div
        key={s.id}
        className={`crs-block cat-${catIndex.get(s.course.categoryId) ?? 0}${s.status === 'CANCELLED' ? ' off' : ''}${past ? ' past' : ''}${resizePreview?.id === s.id ? ' resizing' : ''}`}
        style={{ top, height }}
      >
        <button className="press crs-block-content" onClick={() => openEdit(s)} title={`${localTimeOf(s.startAt, tz)} ${s.course.name} · ${s.coach.name}${s.originalCoach ? `（代 ${s.originalCoach.name}）` : ''} · ${s.room.name} · ${s.bookedCount}/${s.capacity}`}>
        <span className="crs-block-top">
          <span className="crs-block-time">{localTimeOf(s.startAt, tz)}{s.seriesId ? ' ↻' : ''}{s.originalCoach && <b className="crs-sub">代</b>}{s.course.type === 'PRIVATE' && <b className="crs-priv">私</b>}</span>
          <span className={`crs-block-count${full ? ' full' : ''}${short ? ' short' : ''}`}>{s.status === 'CANCELLED' ? '停課' : `${s.bookedCount}/${s.capacity}${full ? ' 額滿' : ''}`}</span>
        </span>
        <span className="crs-block-name">{s.course.name}</span>
        {height > 52 && <span className="crs-block-meta">{s.coach.name}{s.originalCoach ? `（代 ${s.originalCoach.name}）` : ''} · {s.room.name}</span>}
        </button>
        {canResize && <button type="button" className="crs-resize-handle" aria-label={`拖曳調整 ${s.course.name} 的課程時長，目前 ${minutes} 分鐘；點擊可開啟編輯`} title={`拖曳調整時長 · ${minutes} 分鐘（每 5 分鐘）`} onPointerDown={(event) => startResize(event, s)} onPointerMove={moveResize} onPointerUp={(event) => { moveResize(event); void finishResize(event); }} onPointerCancel={() => { resizeRef.current = null; setResizePreview(null); }} onClick={(event) => { event.stopPropagation(); if (event.detail === 0) openEdit(s); }}><span /></button>}
        {resizePreview?.id === s.id && <span className="crs-resize-value">{minutes} 分鐘</span>}
      </div>
    );
  }

  // ---------- 排課 ----------
  function openSchedule(date: string, time: string) {
    if (!catalog || !canEdit) return;
    const course = courses.find((c) => c.active);
    if (!course) return flash('請先在「課程項目」新增並上架課程', true);
    setForm(defaults(course, { date, time, repeatMode: 'once', repeatWeeks: 1, weekdays: [weekdayOf(date)] }));
  }
  function defaults(course: (typeof courses)[number], keep: Pick<SchedForm, 'date' | 'time' | 'repeatMode' | 'repeatWeeks' | 'weekdays'>): SchedForm {
    const coach = catalog!.coaches.find((c) => c.categoryIds.includes(course.categoryId));
    const room = catalog!.rooms.find((r) => r.capacity >= (course.defaultCapacity ?? 1)) ?? catalog!.rooms[0];
    const capacity = Math.min(course.defaultCapacity ?? room?.capacity ?? 1, room?.capacity ?? 1);
    return { ...keep, courseId: course.id, coachId: coach?.id ?? '', roomId: room?.id ?? '', minutes: course.defaultMinutes, capacity, minSize: Math.min(course.defaultMinSize, capacity) };
  }

  async function submitSchedule(f: SchedForm) {
    if (busy) return;
    setBusy(true);
    try {
      const { repeatMode, weekdays, ...values } = f;
      const r = await api.scheduleSessions({ ...values, repeatWeeks: repeatMode === 'once' ? 1 : f.repeatWeeks, ...(repeatMode === 'days' ? { weekdays } : {}) });
      const skipped = r.skipped.map((x) => `${fmtShort(localDateOf(x.startAt, tz))}（${SKIP_REASON[x.reason] ?? x.reason}）`).join('、');
      flash(`已排 ${r.created.length} 堂課${skipped ? `；略過 ${skipped}` : ''}`, r.skipped.length > 0);
      setForm(null);
      await Promise.all([loadWeek(), loadCatalog()]);
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  function renderScheduleSheet(f: SchedForm) {
    const course = courses.find((c) => c.id === f.courseId);
    const room = catalog!.rooms.find((r) => r.id === f.roomId);
    const coaches = catalog!.coaches.filter((c) => course && c.categoryIds.includes(course.categoryId));
    const set = (p: Partial<SchedForm>) => setForm({ ...f, ...p });
    const repeatWeeks = f.repeatMode === 'once' ? 1 : f.repeatWeeks;
    const firstWeekday = weekdayOf(f.date);
    const plannedDates = Array.from({ length: repeatWeeks }, (_, weekIndex) =>
      f.repeatMode === 'days'
        ? f.weekdays.map((weekday) => 7 * weekIndex + (weekday - firstWeekday + 7) % 7).sort((a, b) => a - b)
        : [7 * weekIndex],
    ).flat().map((offset) => addDaysTo(f.date, offset));
    const ok = !!course && !!f.coachId && !!room && f.capacity >= 1 && f.capacity <= room.capacity && f.minSize >= 1 && f.minSize <= f.capacity && f.minutes >= 5 && f.minutes <= 600 && f.minutes % 5 === 0 && repeatWeeks >= (f.repeatMode === 'same' ? 2 : 1) && repeatWeeks <= 12 && plannedDates.length > 0;
    return (
      <Sheet title="排課" onClose={() => !busy && setForm(null)}>
        <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (ok) void submitSchedule(f); }}>
          <label className="span2">
            <span>課程</span>
            <SearchSelect value={f.courseId} onChange={(e) => { const c = courses.find((x) => x.id === e.target.value)!; setForm(defaults(c, f)); }}>
              {catalog!.categories.map((cat) => (
                <optgroup key={cat.id} label={cat.name}>
                  {cat.courses.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}（{c.defaultMinutes} 分）</option>)}
                </optgroup>
              ))}
            </SearchSelect>
          </label>
          <label>
            <span>開始日期</span>
            <input type="date" value={f.date} min={today} onChange={(e) => e.target.value && set({ date: e.target.value })} />
          </label>
          <label>
            <span>開始時間</span>
            <input type="time" step={300} value={f.time} onChange={(e) => e.target.value && set({ time: e.target.value })} />
          </label>
          <label>
            <span>教練{coaches.length === 0 && <em className="staff-warn">沒有可教這類課的教練</em>}</span>
            <SearchSelect value={f.coachId} onChange={(e) => set({ coachId: e.target.value })}>
              {coaches.map((c) => <option key={c.id} value={c.id}>{c.name}（{coachTypeLabel(c.type)}）</option>)}
            </SearchSelect>
          </label>
          <label>
            <span>教室</span>
            <SearchSelect value={f.roomId} onChange={(e) => { const r = catalog!.rooms.find((x) => x.id === e.target.value)!; set({ roomId: r.id, capacity: Math.min(f.capacity, r.capacity), minSize: Math.min(f.minSize, r.capacity) }); }}>
              {catalog!.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}{r.tier === 'VIP' ? '（VIP）' : ''} · {r.capacity} 人</option>)}
            </SearchSelect>
          </label>
          <label>
            <span>長度（分鐘）</span>
            <input type="number" min={5} max={600} step={5} value={f.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })} />
          </label>
          <label>
            <span>人數上限<em className="muted">教室最多 {room?.capacity ?? '–'} 人</em></span>
            <input type="number" min={1} max={room?.capacity} value={f.capacity} onChange={(e) => set({ capacity: Number(e.target.value) })} />
          </label>
          <label>
            <span>最低開課人數</span>
            <input type="number" min={1} max={f.capacity} value={f.minSize} onChange={(e) => set({ minSize: Number(e.target.value) })} />
          </label>
          <div className="crs-field span2">
            <span>重複模式</span>
            <div className="crs-chips">
              {([['once', '不重複'], ['same', '每週同時段'], ['days', '指定每週星期']] as const).map(([mode, label]) => (
                <button type="button" key={mode} className={`press${f.repeatMode === mode ? ' on' : ''}`} onClick={() => set({ repeatMode: mode, repeatWeeks: mode === 'same' ? Math.max(2, f.repeatWeeks) : mode === 'days' ? Math.max(1, f.repeatWeeks) : 1 })}>{label}</button>
              ))}
            </div>
          </div>
          {f.repeatMode === 'days' && <div className="crs-field span2">
            <span>每週固定星期</span>
            <div className="crs-chips crs-weekdays">
              {['日', '一', '二', '三', '四', '五', '六'].map((label, weekday) => (
                <button type="button" key={weekday} aria-pressed={f.weekdays.includes(weekday)} className={`press${f.weekdays.includes(weekday) ? ' on' : ''}`} onClick={() => set({ weekdays: f.weekdays.includes(weekday) ? f.weekdays.filter((day) => day !== weekday) : [...f.weekdays, weekday] })}>週{label}</button>
              ))}
            </div>
          </div>}
          {f.repeatMode !== 'once' && <label className="span2">
            <span>重複週數<em className="muted">最多 12 週</em></span>
            <input type="number" min={f.repeatMode === 'same' ? 2 : 1} max={12} step={1} value={f.repeatWeeks} onChange={(e) => set({ repeatWeeks: Number(e.target.value) })} />
          </label>}
          <p className="crs-summary span2">
            {f.repeatMode === 'once'
              ? `${fmtDate(f.date)} ${f.time} 開課`
              : f.repeatMode === 'same'
                ? `每${weekdayLabel(f.date)} ${f.time}，連續 ${repeatWeeks} 週，共 ${plannedDates.length} 堂`
                : `每週 ${[...f.weekdays].sort((a, b) => a - b).map((day) => `週${'日一二三四五六'[day]}`).join('、') || '尚未選擇'} ${f.time}，重複 ${repeatWeeks} 週，預計 ${plannedDates.length} 堂`}
            {plannedDates.length > 0 ? `（${fmtShort(plannedDates[0])} 至 ${fmtShort(plannedDates[plannedDates.length - 1])}）` : ''}。教練或教室已有課的日期會自動略過。
          </p>
          <div className="crs-actions span2">
            <button type="button" className="press staff-action" onClick={() => setForm(null)} disabled={busy}>取消</button>
            <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '排課中…' : plannedDates.length > 1 ? `排入 ${plannedDates.length} 堂` : '確定排課'}</button>
          </div>
        </form>
      </Sheet>
    );
  }

  // ---------- 課程編輯 ----------
  function openEdit(s: ScheduleSession) {
    setEdit({
      s,
      f: { coachId: s.coach.id, roomId: s.room.id, capacity: s.capacity, minSize: s.minSize, date: localDateOf(s.startAt, tz), time: localTimeOf(s.startAt, tz), minutes: s.minutes },
    });
  }

  async function submitEdit() {
    if (!edit || busy) return;
    const { s, f } = edit;
    const p: Record<string, unknown> = {};
    if (f.coachId !== s.coach.id) p.coachId = f.coachId;
    if (f.roomId !== s.room.id) p.roomId = f.roomId;
    if (f.capacity !== s.capacity) p.capacity = f.capacity;
    if (f.minSize !== s.minSize) p.minSize = f.minSize;
    if (f.minutes !== s.minutes) p.minutes = f.minutes;
    if (f.date !== localDateOf(s.startAt, tz) || f.time !== localTimeOf(s.startAt, tz)) Object.assign(p, { date: f.date, time: f.time });
    if (!Object.keys(p).length) return setEdit(null);
    setBusy(true);
    try {
      await api.updateSession(s.id, p);
      flash(`已更新 ${s.course.name}`);
      setEdit(null);
      await loadWeek();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  function renderEditSheet() {
    const { s, f } = edit!;
    const started = new Date(s.startAt).getTime() <= Date.now();
    const locked = !canEdit || started || s.status === 'CANCELLED';
    const timeLocked = locked || s.bookedCount > 0;
    const course = courses.find((c) => c.id === s.course.id);
    const coaches = catalog!.coaches.filter((c) => course && c.categoryIds.includes(course.categoryId));
    const room = catalog!.rooms.find((r) => r.id === f.roomId);
    const set = (p: Partial<EditForm>) => setEdit({ s, f: { ...f, ...p } });
    const ok = !!room && f.capacity >= Math.max(1, s.bookedCount) && f.capacity <= room.capacity && f.minSize >= 1 && f.minSize <= f.capacity && f.minutes >= 5 && f.minutes <= 600 && f.minutes % 5 === 0;
    return (
      <Sheet title={`${localTimeOf(s.startAt, tz)} ${s.course.name}`} onClose={() => !busy && setEdit(null)}>
        <div className="crs-edit-head">
          <span className={`staff-chip${s.status === 'CANCELLED' ? ' tone-off' : ''}`}>{s.status === 'CANCELLED' ? '已停課' : started ? '已開始／結束' : '尚未開始'}</span>
          <span className="muted" style={{ fontSize: 13 }}>
            {fmtDate(localDateOf(s.startAt, tz))} · 已預約 {s.bookedCount}/{s.capacity}
            {s.seriesId ? ' · 每週重複的課程之一' : ''}
            {s.originalCoach ? ` · 代課（原定 ${s.originalCoach.name}）` : ''}
            {!started && new Date(s.bookingOpenAt).getTime() > Date.now() ? ` · ${fmtShort(localDateOf(s.bookingOpenAt, tz))} 開放預約` : ''}
          </span>
        </div>
        <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (ok && !locked) void submitEdit(); }}>
          <label>
            <span>日期{s.bookedCount > 0 && !locked && <em className="muted">已有預約，無法改時間</em>}</span>
            <input type="date" value={f.date} min={today} disabled={timeLocked} onChange={(e) => e.target.value && set({ date: e.target.value })} />
          </label>
          <label>
            <span>開始時間</span>
            <input type="time" step={300} value={f.time} disabled={timeLocked} onChange={(e) => e.target.value && set({ time: e.target.value })} />
          </label>
          <label>
            <span>教練{f.coachId !== (s.originalCoach?.id ?? s.coach.id) && <em className="staff-warn">將標示為代課</em>}</span>
            <SearchSelect value={f.coachId} disabled={locked} onChange={(e) => set({ coachId: e.target.value })}>
              {coaches.map((c) => <option key={c.id} value={c.id}>{c.name}（{coachTypeLabel(c.type)}）</option>)}
            </SearchSelect>
          </label>
          <label>
            <span>教室</span>
            <SearchSelect value={f.roomId} disabled={locked} onChange={(e) => set({ roomId: e.target.value })}>
              {catalog!.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.capacity} 人</option>)}
            </SearchSelect>
          </label>
          <label>
            <span>長度（分鐘）</span>
            <input type="number" min={5} step={5} value={f.minutes} disabled={timeLocked} onChange={(e) => set({ minutes: Number(e.target.value) })} />
          </label>
          <label>
            <span>人數上限<em className="muted">至少 {Math.max(1, s.bookedCount)}，最多 {room?.capacity}</em></span>
            <input type="number" min={Math.max(1, s.bookedCount)} max={room?.capacity} value={f.capacity} disabled={locked} onChange={(e) => set({ capacity: Number(e.target.value) })} />
          </label>
          <label>
            <span>最低開課人數</span>
            <input type="number" min={1} max={f.capacity} value={f.minSize} disabled={locked} onChange={(e) => set({ minSize: Number(e.target.value) })} />
          </label>
          <p className="crs-summary span2">要停課或核銷報到，請到「課程報到」分頁。</p>
          <div className="crs-actions span2">
            <button type="button" className="press staff-action" onClick={() => setEdit(null)} disabled={busy}>關閉</button>
            {!locked && <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '儲存中…' : '儲存變更'}</button>}
          </div>
        </form>
      </Sheet>
    );
  }
}

// ================= 課程項目 =================

function CourseCatalogView({ api, catalog, catIndex, flash, reload }: { api: StaffApi; catalog: CourseCatalog; catIndex: Map<string, number>; flash: (m: string, e?: boolean) => void; reload: () => Promise<void> }) {
  const [sel, setSel] = useState<string | null>(null); // course id, or 'new'
  const [draft, setDraft] = useState<CourseInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const all = catalog.categories.flatMap((c) => c.courses.map((k) => ({ ...k, categoryId: c.id })));

  function pick(c: AdminCourse & { categoryId: string }) {
    setSel(c.id);
    setDraft({ name: c.name, categoryId: c.categoryId, type: c.type, defaultMinutes: c.defaultMinutes, defaultCapacity: c.defaultCapacity, defaultMinSize: c.defaultMinSize, description: c.description, active: c.active });
  }
  function startNew(categoryId = catalog.categories[0]?.id ?? '') {
    setSel('new');
    setDraft({ name: '', categoryId, type: 'GROUP', defaultMinutes: 60, defaultCapacity: 12, defaultMinSize: 3, description: '', active: true });
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const body = { ...draft, name: draft.name.trim(), description: draft.description?.trim() || null };
      const r = sel === 'new' ? await api.createCourse(body) : await api.updateCourse(sel!, body);
      flash(sel === 'new' ? `已新增課程「${r.name}」` : `已儲存「${r.name}」`);
      setSel(r.id);
      await reload();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  async function toggle(c: AdminCourse) {
    try {
      await api.updateCourse(c.id, { active: !c.active });
      flash(c.active ? `「${c.name}」已下架，已排的課不受影響` : `「${c.name}」已上架`);
      if (sel === c.id && draft) setDraft({ ...draft, active: !c.active });
      await reload();
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }
  async function addCategory() {
    const name = newCat?.trim();
    if (!name) return;
    try {
      const c = await api.createCategory(name);
      flash(`已新增類別「${c.name}」`);
      setNewCat(null);
      await reload();
      startNew(c.id);
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }

  const d = draft;
  const ok = !!d && d.name.trim().length > 0 && d.name.trim().length <= 40 && !!d.categoryId && d.defaultMinutes >= 5 && d.defaultMinutes <= 600
    && (d.defaultCapacity === null || d.defaultCapacity >= 1) && d.defaultMinSize >= 1 && (d.defaultCapacity === null || d.defaultMinSize <= d.defaultCapacity);
  const cur = all.find((c) => c.id === sel);

  return (
    <div className="crs-catalog">
      <div className="crs-cat-list">
        {catalog.canEdit && (
          <div className="crs-cat-tools">
            <button className="press staff-action strong" onClick={() => startNew()}><IconPlus size={16} /> 新增課程</button>
            {newCat === null ? (
              <button className="press staff-action" onClick={() => setNewCat('')}>新增類別</button>
            ) : (
              <form className="crs-newcat" onSubmit={(e) => { e.preventDefault(); void addCategory(); }}>
                <input autoFocus maxLength={20} placeholder="類別名稱，例：核心訓練" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
                <button className="press staff-action strong" disabled={!newCat.trim()}>新增</button>
                <button type="button" className="press staff-action" onClick={() => setNewCat(null)}>取消</button>
              </form>
            )}
          </div>
        )}
        {catalog.categories.map((cat) => (
          <section key={cat.id} className="crs-cat">
            <div className="crs-cat-head">
              <i className={`sw cat-${catIndex.get(cat.id)}`} />
              <span className="serif">{cat.name}</span>
              <span className="muted" style={{ fontSize: 12 }}>{cat.courses.length} 個課程</span>
            </div>
            {cat.courses.length === 0 && <p className="muted" style={{ fontSize: 13, margin: '4px 6px 8px' }}>還沒有課程{catalog.canEdit && <> · <button className="crs-link" onClick={() => startNew(cat.id)}>新增</button></>}</p>}
            {cat.courses.map((c) => (
              <div key={c.id} className={`crs-course${sel === c.id ? ' on' : ''}${c.active ? '' : ' inactive'}`}>
                <button className="press crs-course-main" onClick={() => pick({ ...c, categoryId: cat.id })}>
                  <span style={{ fontSize: 15, fontWeight: 700 }}>{c.name}{!c.active && <span className="muted">（已下架）</span>}</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {c.type === 'GROUP' ? '團課' : '私人課'} · {c.defaultMinutes} 分鐘 · {c.defaultCapacity ? `${c.defaultCapacity} 人` : '依教室'} · 最低 {c.defaultMinSize} 人開課
                  </span>
                  <span style={{ fontSize: 12 }}>{c.upcomingSessions > 0 ? `接下來有 ${c.upcomingSessions} 堂` : <span className="muted">尚未排課</span>}</span>
                </button>
                {catalog.canEdit && (
                  <button className={`crs-switch${c.active ? ' on' : ''}`} role="switch" aria-checked={c.active} aria-label={`${c.name} ${c.active ? '上架中' : '已下架'}`} onClick={() => void toggle(c)}>
                    <span />
                  </button>
                )}
              </div>
            ))}
          </section>
        ))}
      </div>

      <section className="staff-contract-detail crs-editor">
        {!d ? (
          <div className="empty" style={{ padding: '40px 10px' }}>
            <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>選擇一個課程來檢視或編輯</span>
            <span className="muted" style={{ fontSize: 13 }}>課程的時長、人數是排課時的預設值，已排的課不會被改動。</span>
          </div>
        ) : (
          <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (ok && catalog.canEdit) void save(); }}>
            <div className="span2 staff-roster-head" style={{ padding: '0 0 12px' }}>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700, flex: 1 }}>{sel === 'new' ? '新增課程' : cur?.name}</span>
              {!catalog.canEdit && <span className="staff-chip tone-past">僅店長可編輯</span>}
            </div>
            <label className="span2">
              <span>課程名稱</span>
              <input value={d.name} maxLength={40} placeholder="例：燃脂循環" disabled={!catalog.canEdit} onChange={(e) => setDraft({ ...d, name: e.target.value })} />
            </label>
            <label>
              <span>類別</span>
              <SearchSelect value={d.categoryId} disabled={!catalog.canEdit} onChange={(e) => setDraft({ ...d, categoryId: e.target.value })}>
                {catalog.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SearchSelect>
            </label>
            <div className="crs-field">
              <span>形式</span>
              <div className="crs-chips">
                {([['GROUP', '團課'], ['PRIVATE', '私人課']] as const).map(([k, l]) => (
                  <button type="button" key={k} disabled={!catalog.canEdit} className={`press${d.type === k ? ' on' : ''}`} onClick={() => setDraft({ ...d, type: k })}>{l}</button>
                ))}
              </div>
            </div>
            <label>
              <span>預設長度（分鐘）</span>
              <input type="number" min={5} max={600} step={5} value={d.defaultMinutes} disabled={!catalog.canEdit} onChange={(e) => setDraft({ ...d, defaultMinutes: Number(e.target.value) })} />
            </label>
            <label>
              <span>預設人數上限<em className="muted">留空＝依教室</em></span>
              <input type="number" min={1} value={d.defaultCapacity ?? ''} disabled={!catalog.canEdit} onChange={(e) => setDraft({ ...d, defaultCapacity: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
            <label>
              <span>最低開課人數</span>
              <input type="number" min={1} value={d.defaultMinSize} disabled={!catalog.canEdit} onChange={(e) => setDraft({ ...d, defaultMinSize: Number(e.target.value) })} />
            </label>
            <div className="crs-field">
              <span>狀態</span>
              <div className="crs-chips">
                {([[true, '上架'], [false, '下架']] as const).map(([k, l]) => (
                  <button type="button" key={l} disabled={!catalog.canEdit} className={`press${d.active === k ? ' on' : ''}`} onClick={() => setDraft({ ...d, active: k })}>{l}</button>
                ))}
              </div>
            </div>
            <label className="span2">
              <span>課程說明<em className="muted">{(d.description ?? '').length} / 500</em></span>
              <textarea rows={4} maxLength={500} value={d.description ?? ''} placeholder="課程內容、適合對象、需要準備的物品…" disabled={!catalog.canEdit} onChange={(e) => setDraft({ ...d, description: e.target.value })} />
            </label>
            {cur && cur.prices.length > 0 && (
              <p className="crs-summary span2">價格（依教室等級）：{cur.prices.map((p) => `${p.roomTier === 'VIP' ? 'VIP' : '一般'} ${p.price ? `NT$ ${Number(p.price).toLocaleString()}` : '未定'}`).join('、')}</p>
            )}
            {catalog.canEdit && (
              <div className="crs-actions span2">
                <button type="button" className="press staff-action" onClick={() => { setSel(null); setDraft(null); }} disabled={busy}>取消</button>
                <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '儲存中…' : sel === 'new' ? '新增課程' : '儲存'}</button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

// ================= 預約規則 =================

const RULES: { key: RuleKey; title: string; unit: string; hint: string; min: number; max: number }[] = [
  { key: 'bookingOpenDays', title: '開放預約', unit: '天前', hint: '課程開始前幾天，會員可以開始預約', min: 1, max: 60 },
  { key: 'publishDays', title: '課表公開', unit: '天前', hint: '課程開始前幾天，會員端看得到這堂課（需 ≥ 開放預約天數）', min: 1, max: 90 },
  { key: 'cancelDeadlineHours', title: '取消截止', unit: '小時前', hint: '課程開始前幾小時之後，會員就不能自行取消', min: 0, max: 168 },
];

function RulesView({ api, canEdit, flash }: { api: StaffApi; canEdit: boolean; flash: (m: string, e?: boolean) => void }) {
  const [rules, setRules] = useState<BookingRules | null>(null);
  const [draft, setDraft] = useState<Record<RuleKey, number | null> | null>(null);
  const [applyFuture, setApplyFuture] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.rules();
      setRules(r);
      setDraft({ ...r.branch });
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);

  if (!rules || !draft) return <div className="skeleton" style={{ height: 320, borderRadius: 20 }} />;
  const value = (k: RuleKey) => draft[k] ?? rules.tenant[k];
  const dirty = RULES.some((r) => draft[r.key] !== rules.branch[r.key]);
  const ok = value('publishDays') >= value('bookingOpenDays') && RULES.every((r) => value(r.key) >= r.min && value(r.key) <= r.max);

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.updateRules({ ...draft!, applyToFuture: applyFuture });
      flash(`預約規則已更新${applyFuture && r.sessionsUpdated ? `，${r.sessionsUpdated} 個未開放的課程時間已同步調整` : ''}`);
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="crs-rules">
      {RULES.map((r) => {
        const inherited = draft[r.key] === null;
        return (
          <section key={r.key} className="ins-card crs-rule">
            <div className="ins-card-head"><span className="serif">{r.title}</span>{inherited && <span className="staff-chip">沿用品牌預設</span>}</div>
            <div className="crs-rule-value">
              <button className="press crs-step" disabled={!canEdit || value(r.key) <= r.min} onClick={() => setDraft({ ...draft, [r.key]: value(r.key) - 1 })} aria-label="減少">−</button>
              <span className="serif">{value(r.key)}</span>
              <button className="press crs-step" disabled={!canEdit || value(r.key) >= r.max} onClick={() => setDraft({ ...draft, [r.key]: value(r.key) + 1 })} aria-label="增加">＋</button>
              <span className="muted">{r.unit}</span>
            </div>
            <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>{r.hint}</p>
            {canEdit && !inherited && (
              <button className="crs-link" style={{ marginTop: 8 }} onClick={() => setDraft({ ...draft, [r.key]: null })}>改回品牌預設（{rules.tenant[r.key]} {r.unit}）</button>
            )}
          </section>
        );
      })}
      <section className="ins-card ins-span-all crs-rule-foot">
        <label className="crs-check">
          <input type="checkbox" checked={applyFuture} disabled={!canEdit} onChange={(e) => setApplyFuture(e.target.checked)} />
          同時調整已排好、但還沒公開／還沒開放預約的課程
        </label>
        {!ok && <span className="staff-warn" style={{ fontSize: 13 }}>課表公開天數不能少於開放預約天數</span>}
        <span style={{ flex: 1 }} />
        {canEdit ? (
          <>
            <button className="press staff-action" disabled={!dirty || busy} onClick={() => setDraft({ ...rules.branch })}>還原</button>
            <button className="press staff-action strong" disabled={!dirty || !ok || busy} onClick={() => void save()}>{busy ? '儲存中…' : '儲存規則'}</button>
          </>
        ) : <span className="staff-chip tone-past">僅店長可編輯</span>}
      </section>
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-bg staff-stop-sheet crs-sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet crs-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <span className="serif" style={{ fontSize: 22, fontWeight: 700 }}>{title}</span>
        {children}
      </div>
    </div>
  );
}

// ================= 教練 =================

const TYPE_HINT: Record<CoachInput['type'], string> = {
  STAFF: '場館聘任、固定在館內值班授課',
  FREELANCE: '外部合作，依課程或時段接課',
};

function CoachesView({ api, flash, onChange }: { api: StaffApi; flash: (m: string, e?: boolean) => void; onChange: () => void }) {
  const [list, setList] = useState<CoachList | null>(null);
  const [filter, setFilter] = useState<'ALL' | CoachInput['type']>('ALL');
  const [sel, setSel] = useState<string | null>(null); // coach id or 'new'
  const [draft, setDraft] = useState<CoachInput | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await api.coaches());
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);
  if (!list) return <div className="skeleton" style={{ height: 320, borderRadius: 20 }} />;

  const shown = list.coaches.filter((c) => filter === 'ALL' || c.type === filter);
  const count = (t: CoachInput['type']) => list.coaches.filter((c) => c.type === t && c.active).length;
  const catName = (id: string) => list.categories.find((c) => c.id === id)?.name ?? '';
  const cur = list.coaches.find((c) => c.id === sel);

  function pick(id: string) {
    const c = list!.coaches.find((x) => x.id === id)!;
    setSel(id);
    setDraft({ name: c.name, type: c.type, categoryIds: c.categoryIds, active: c.active });
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const body = { ...draft, name: draft.name.trim() };
      const r = sel === 'new' ? await api.createCoach(body) : await api.updateCoach(sel!, body);
      flash(sel === 'new' ? `已新增${coachTypeLabel(r.type)}「${r.name}」` : `已儲存「${r.name}」`);
      setSel(r.id);
      await load();
      onChange();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  const d = draft;
  const ok = !!d && d.name.trim().length > 0 && d.name.trim().length <= 30;

  return (
    <div className="crs-catalog">
      <div className="crs-cat-list">
        <div className="crs-cat-tools">
          <div className="ins-seg crs-mini" role="group" aria-label="身份別">
            {([['ALL', `全部 ${list.coaches.length}`], ['STAFF', `館內常駐 ${count('STAFF')}`], ['FREELANCE', `自由教練 ${count('FREELANCE')}`]] as const).map(([k, l]) => (
              <button key={k} aria-pressed={filter === k} className={`press${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          {list.canEdit && (
            <button className="press staff-action strong" onClick={() => { setSel('new'); setDraft({ name: '', type: filter === 'FREELANCE' ? 'FREELANCE' : 'STAFF', categoryIds: [], active: true }); }}>
              <IconPlus size={16} /> 新增教練
            </button>
          )}
        </div>
        {shown.length === 0 && <p className="muted" style={{ fontSize: 14, margin: 8 }}>沒有符合的教練。</p>}
        {shown.map((c) => (
          <button key={c.id} className={`press crs-coach${sel === c.id ? ' on' : ''}${c.active ? '' : ' inactive'}`} onClick={() => pick(c.id)}>
            {c.avatarUrl ? <img src={c.avatarUrl} alt="" className="staff-coach-avatar" /> : <span className="staff-coach-avatar serif">{c.name.charAt(0)}</span>}
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <b style={{ fontSize: 15 }}>{c.name}</b>
                <span className={`crs-type ${c.type === 'STAFF' ? 'staff' : 'free'}`}>{coachTypeLabel(c.type)}</span>
                {!c.active && <span className="staff-chip tone-off">停用</span>}
              </span>
              <span className="muted" style={{ fontSize: 12 }}>{c.categoryIds.length ? c.categoryIds.map(catName).join('、') : '尚未設定可教類別'}</span>
            </span>
            <span className="crs-coach-load">
              <b className="serif">{c.next7Days}</b>
              <small>7 天內</small>
            </span>
          </button>
        ))}
      </div>

      <section className="staff-contract-detail crs-editor">
        {!d ? (
          <div className="empty" style={{ padding: '40px 10px' }}>
            <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>選擇一位教練來檢視或編輯</span>
            <span className="muted" style={{ fontSize: 13 }}>只有具備該類別資格、且在職的教練，才會出現在排課的教練選單。</span>
          </div>
        ) : (
          <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (ok && list.canEdit) void save(); }}>
            <div className="span2 staff-roster-head" style={{ padding: '0 0 12px' }}>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700, flex: 1 }}>{sel === 'new' ? '新增教練' : cur?.name}</span>
              {!list.canEdit && <span className="staff-chip tone-past">僅店長可編輯</span>}
            </div>
            <label className="span2">
              <span>姓名</span>
              <input value={d.name} maxLength={30} placeholder="例：阿傑教練" disabled={!list.canEdit} onChange={(e) => setDraft({ ...d, name: e.target.value })} />
            </label>
            <div className="crs-field span2">
              <span>身份別</span>
              <div className="crs-type-pick">
                {(['STAFF', 'FREELANCE'] as const).map((t) => (
                  <button type="button" key={t} disabled={!list.canEdit} className={`press${d.type === t ? ' on' : ''}`} onClick={() => setDraft({ ...d, type: t })}>
                    <b>{coachTypeLabel(t)}</b>
                    <small>{TYPE_HINT[t]}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className="crs-field span2">
              <span>可教類別<em className="muted">排課時只會列出有資格的教練</em></span>
              <div className="crs-chips">
                {list.categories.map((c) => {
                  const on = d.categoryIds.includes(c.id);
                  return (
                    <button type="button" key={c.id} disabled={!list.canEdit} className={`press${on ? ' on' : ''}`}
                      onClick={() => setDraft({ ...d, categoryIds: on ? d.categoryIds.filter((x) => x !== c.id) : [...d.categoryIds, c.id] })}>
                      {on ? '✓ ' : ''}{c.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="crs-field span2">
              <span>狀態</span>
              <div className="crs-chips">
                {([[true, '在職'], [false, '停用']] as const).map(([k, l]) => (
                  <button type="button" key={l} disabled={!list.canEdit} className={`press${d.active === k ? ' on' : ''}`} onClick={() => setDraft({ ...d, active: k })}>{l}</button>
                ))}
              </div>
            </div>
            {cur && (
              <p className="crs-summary span2">
                接下來共 {cur.upcomingSessions} 堂課（7 天內 {cur.next7Days} 堂）。
                {!d.active && cur.upcomingSessions > 0 ? '停用後已排的課仍會照常進行，請到課表改派其他教練（會標示為代課）。' : ''}
                {cur.hasStaffAccount ? '已綁定員工帳號。' : ''}
              </p>
            )}
            {list.canEdit && (
              <div className="crs-actions span2">
                <button type="button" className="press staff-action" onClick={() => { setSel(null); setDraft(null); }} disabled={busy}>取消</button>
                <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '儲存中…' : sel === 'new' ? '新增教練' : '儲存'}</button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
