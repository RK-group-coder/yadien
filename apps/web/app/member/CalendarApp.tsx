'use client';

import { useEffect, useState } from 'react';
import type { Api, MyBookings, SessionRow } from './api';
import { addDaysTo, dayOf, daysInMonth, fmtDate, localDateOf, localTimeOf, monthStart, weekdayOf } from './format';
import { errorMessage } from './errors';
import { IconCalendar, IconChevron } from './icons';

interface Props {
  api: Api; tz: string; today: string; bookings: MyBookings | null;
  selected: string; onSelect: (date: string) => void;
  onOpen: (session: SessionRow) => void; onCancel: (id: string) => void;
}

export default function CalendarApp({ api, tz, today, bookings, selected, onSelect, onOpen, onCancel }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [month, setMonth] = useState(() => monthStart(selected));
  const [tab, setTab] = useState<'mine' | 'classes'>('mine');
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (tab !== 'classes') return;
    let alive = true;
    setLoading(true); setError(null); setRows([]);
    api.sessions(selected).then(data => { if (alive) setRows(data); })
      .catch(e => { if (alive) setError(errorMessage(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [api, selected, tab, retry]);
  // a booking the member cancelled is treated as if it was never made: no row, no mark
  const all = [...(bookings?.upcoming ?? []), ...(bookings?.history ?? [])].filter(b => b.status !== 'CANCELLED');
  const active = new Set((bookings?.upcoming ?? []).map(b => b.session.id));
  const marked = new Set(all.filter(b => b.status !== 'CANCELLED' && b.session.status !== 'CANCELLED').map(b => localDateOf(b.session.startAt, tz)));
  const mine = all.filter(b => localDateOf(b.session.startAt, tz) === selected).sort((a,b) => a.session.startAt.localeCompare(b.session.startAt));
  const count = all.filter(b => b.status === 'BOOKED' && b.session.status !== 'CANCELLED' && b.session.startAt > new Date().toISOString() && localDateOf(b.session.startAt, tz).slice(0,7) === month.slice(0,7)).length;
  const start = expanded ? addDaysTo(month, -weekdayOf(month)) : addDaysTo(selected, -weekdayOf(selected));
  const cells = expanded ? Math.ceil((weekdayOf(month) + daysInMonth(month)) / 7) * 7 : 7;
  function move(offset: number) {
    const next = expanded ? monthStart(month, offset) : addDaysTo(selected, offset * 7);
    setMonth(monthStart(next)); onSelect(next);
  }
  return <div className="screen calendar-screen">
    <header className="topbar calendar-heading"><div><h1 className="serif">行事曆</h1><span className="calendar-summary">本月還有 {count} 堂預約</span></div><button className="press calendar-today" onClick={() => { setMonth(monthStart(today)); onSelect(today); }}>今天</button></header>
    <div className="scroll calendar-content">
      <section className="calendar-panel" aria-label="月曆">
        <div className="calendar-month"><button className="press" aria-label={expanded ? "上一個月" : "上一週"} onClick={() => move(-1)}><IconChevron style={{ transform: 'rotate(180deg)' }} /></button><h2 className="serif" aria-live="polite">{month.slice(0,4)} 年 {Number(month.slice(5,7))} 月</h2><button className="press" aria-label={expanded ? "下一個月" : "下一週"} onClick={() => move(1)}><IconChevron /></button></div>
        <div className="calendar-grid" id="member-calendar-grid">{'日一二三四五六'.split('').map(d => <span className="calendar-weekday" key={d}>{d}</span>)}
          {Array.from({ length: cells }, (_, i) => {
            const d = addDaysTo(start, i); const outside = d.slice(0,7) !== month.slice(0,7);
            return <button key={d} className={`press calendar-day${outside ? ' outside' : ''}${d === today ? ' today' : ''}${d === selected ? ' selected' : ''}`} aria-label={`${d}${d === today ? '，今天' : ''}${marked.has(d) ? '，有預約' : ''}`} aria-pressed={d === selected} aria-current={d === today ? 'date' : undefined} onClick={() => { onSelect(d); if (outside) setMonth(monthStart(d)); }}><span>{dayOf(d)}</span><span className={`calendar-dot${marked.has(d) ? ' marked' : ''}`} /></button>;
          })}
        </div><div className="calendar-footer"><span className="calendar-legend"><span className="calendar-dot marked" /> 有預約紀錄</span><button className="press calendar-collapse" aria-expanded={expanded} aria-controls="member-calendar-grid" onClick={() => setExpanded(v => !v)}>{expanded ? '收合為週曆' : '展開月曆'}<IconChevron size={16} style={{ transform: expanded ? 'rotate(-90deg)' : 'rotate(90deg)' }} /></button></div>
      </section>
      <div className="calendar-tabs" aria-label="行事曆內容">{([['mine','我的預約'],['classes','探索課程']] as const).map(([key,label]) => <button key={key} className="press" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
      <div className="calendar-agenda-title"><h2>{fmtDate(selected)}</h2><span className="muted">{tab === 'mine' ? `${mine.length} 筆紀錄` : '當日未開始課程'}</span></div>
      <div className="calendar-agenda" aria-live="polite" aria-busy={tab === 'classes' && loading}>
        {tab === 'mine' ? bookings === null ? <div className="empty">正在載入預約…</div> : mine.length ? mine.map(b => {
          const s = b.session;
          const status = s.status === 'CANCELLED' ? '已停課' : b.status === 'REDEEMED' ? '已上課' : new Date(s.startAt).getTime() <= Date.now() ? '已結束' : '已預約';
          return <article className="calendar-event" key={b.id}><div className="calendar-event-time"><strong>{localTimeOf(s.startAt,tz)}</strong><span>{s.minutes} 分鐘</span></div><div className="calendar-event-info"><span className="calendar-badge">{status}</span><h3>{s.course}</h3><p>{s.coach.name} · {s.room.name}</p><p>{s.branch.name}</p>{b.cancellable && b.status === 'BOOKED' && s.status !== 'CANCELLED' && new Date(b.cancelDeadline).getTime() > Date.now() && <button className="press calendar-cancel" onClick={() => onCancel(b.id)}>取消預約</button>}</div></article>;
        }) : <div className="empty"><IconCalendar /><strong>這天沒有預約紀錄</strong><span className="muted">選一天，安排你的下一堂訓練。</span><button className="press calendar-action" onClick={() => setTab('classes')}>探索當日課程</button></div> : loading ? <div className="empty">正在載入課程…</div> : error ? <div className="empty"><span>{error}</span><button className="press calendar-action" onClick={() => setRetry(n => n+1)}>重試</button></div> : rows.length ? rows.map(s => {
          const booked = active.has(s.id); const disabled = booked || s.seatsLeft <= 0 || !s.bookingOpen;
          return <article className="calendar-event" key={s.id}><div className="calendar-event-time"><strong>{localTimeOf(s.startAt,tz)}</strong><span>{s.minutes} 分鐘</span></div><div className="calendar-event-info"><span className="calendar-badge">{s.category.name}</span><h3>{s.course}</h3><p>{s.coach.name} · {s.room.name}</p><p>{booked ? '你已預約這堂課' : !s.bookingOpen ? `${fmtDate(localDateOf(s.bookingOpenAt,tz))} ${localTimeOf(s.bookingOpenAt,tz)} 開放` : `剩餘 ${Math.max(0,s.seatsLeft)} 個名額`}</p><button className="press calendar-action" disabled={disabled} onClick={() => onOpen(s)}>{booked ? '已預約' : s.seatsLeft <= 0 ? '已額滿' : !s.bookingOpen ? '尚未開放' : '查看與預約'}</button></div></article>;
        }) : <div className="empty"><IconCalendar /><strong>{selected < today ? '這天的課程已結束' : '這天暫無可瀏覽的課程'}</strong><span className="muted">{selected < today ? '可切換「我的預約」查看歷史紀錄。' : '試試其他日期，或稍後再回來看看。'}</span></div>}
      </div>
    </div>
  </div>;
}
