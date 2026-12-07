'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../member/errors';
import { addDaysTo, fmtDate, fmtShort, localTimeOf, maskPhone, monthStart, weekdayLabel } from '../member/format';
import { IconBack, IconChevron, IconSearch } from '../member/icons';
import type { Inside, MemberHit, StaffApi, TrafficDay, TrafficMonth } from './staffApi';

/**
 * 流量統計 tab: who is inside now (with counter check-in / check-out), one day, one month.
 * Laid out like a social "insights" page — headline numbers with the change vs the previous period,
 * then the curve, then the breakdowns.
 */
export interface StaffInsightsProps {
  api: StaffApi;
  tz: string;
  today: string;
  canCheckIn: boolean;
  flash: (msg: string, error?: boolean) => void;
  onInsideChange?: (n: number) => void;
}

type View = 'now' | 'day' | 'month';
const REFRESH_MS = 20_000;
const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06–22, the open hours shown in charts
const WEEK_ROWS = [1, 2, 3, 4, 5, 6, 0]; // Mon..Sun
const WEEK_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

const stay = (fromIso: string, now: number) => {
  const m = Math.max(0, Math.round((now - new Date(fromIso).getTime()) / 60_000));
  return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
};
const minutesLabel = (m: number | null) => (m === null ? '–' : m < 60 ? `${m} 分` : `${Math.floor(m / 60)}h ${m % 60}m`);
const monthLabel = (ym: string) => `${Number(ym.slice(0, 4))} 年 ${Number(ym.slice(5, 7))} 月`;
const shiftMonth = (ym: string, n: number) => monthStart(`${ym}-01`, n).slice(0, 7);

function Delta({ pct, label }: { pct: number | null; label: string }) {
  if (pct === null) return <span className="ins-delta flat">{label}：無資料</span>;
  const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return (
    <span className={`ins-delta ${dir}`}>
      <b>{pct > 0 ? '▲' : pct < 0 ? '▼' : '■'} {Math.abs(pct)}%</b> {label}
    </span>
  );
}

function Kpi({ title, value, unit, sub, children }: { title: string; value: string | number; unit?: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="ins-kpi">
      <span className="ins-kpi-title">{title}</span>
      <span className="ins-kpi-value serif">{value}{unit && <small>{unit}</small>}</span>
      {children}
      {sub && <span className="ins-kpi-sub muted">{sub}</span>}
    </div>
  );
}

/** Occupancy curve (15-minute samples) with an optional dashed comparison line. */
function AreaChart({ values, compare, labels, height = 220 }: { values: number[]; compare?: number[]; labels: string[]; height?: number }) {
  const W = 960;
  const H = height;
  const pad = { l: 34, r: 12, t: 14, b: 26 };
  const n = Math.max(labels.length, 2);
  const max = Math.max(4, ...values, ...(compare ?? []));
  const top = Math.ceil(max / 5) * 5;
  const x = (i: number) => pad.l + (i / (n - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const line = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const i = Math.round((((e.clientX - r.left) / r.width) * W - pad.l) / ((W - pad.l - pad.r) / (n - 1)));
    setHover(i >= 0 && i < values.length ? i : null);
  };
  return (
    <div className="ins-chart-wrap">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="ins-chart" role="img" aria-label="館內人數曲線" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={W - pad.r} y1={y(top * f)} y2={y(top * f)} className="ins-gridline" />
            <text x={pad.l - 8} y={y(top * f) + 4} textAnchor="end" className="ins-axis">{Math.round(top * f)}</text>
          </g>
        ))}
        {labels.map((l, i) => (l ? <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="ins-axis">{l}</text> : null))}
        {compare && compare.length > 1 && <path d={line(compare)} className="ins-line-compare" />}
        {values.length > 1 && (
          <>
            <path d={`${line(values)}L${x(values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} className="ins-area" />
            <path d={line(values)} className="ins-line" />
          </>
        )}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} className="ins-hover-line" />
            <circle cx={x(hover)} cy={y(values[hover])} r={5} className="ins-dot" />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="ins-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{values[hover]} 人</b>
          <span>{labels[hover] || hoverLabel(hover)}</span>
          {compare?.[hover] !== undefined && <span className="muted">上週 {compare[hover]} 人</span>}
        </div>
      )}
    </div>
  );
}
const hoverLabel = (i: number) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`;

/** Vertical bars with value on hover; `highlight` marks one bar. */
function Bars({ items, height = 180, highlight }: { items: { label: string; value: number; muted?: boolean; title: string }[]; height?: number; highlight?: number }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="ins-bars" style={{ height }}>
      {items.map((it, i) => (
        <div key={i} className={`ins-bar${it.muted ? ' muted-bar' : ''}${highlight === i ? ' hi' : ''}`} title={it.title}>
          <span className="ins-bar-val">{it.value > 0 && !it.muted ? it.value : ''}</span>
          <span className="ins-bar-fill" style={{ height: `${(it.value / max) * 100}%` }} />
          <span className="ins-bar-label">{it.label}</span>
        </div>
      ))}
    </div>
  );
}

function Split({ a, b, aLabel, bLabel }: { a: number; b: number; aLabel: string; bLabel: string }) {
  const total = a + b || 1;
  return (
    <div className="ins-split">
      <div className="ins-split-bar">
        <span style={{ width: `${(a / total) * 100}%` }} />
        <span style={{ width: `${(b / total) * 100}%` }} />
      </div>
      <div className="ins-split-legend">
        <span><i className="sw a" />{aLabel} <b>{a}</b>（{Math.round((a / total) * 100)}%）</span>
        <span><i className="sw b" />{bLabel} <b>{b}</b>（{Math.round((b / total) * 100)}%）</span>
      </div>
    </div>
  );
}

export default function StaffInsights({ api, tz, today, canCheckIn, flash, onInsideChange, view, onViewChange }: StaffInsightsProps & { view: View; onViewChange: (view: View) => void }) {
  const [inside, setInside] = useState<Inside | null>(null);
  const [todayStats, setTodayStats] = useState<TrafficDay | null>(null);
  const [date, setDate] = useState(today);
  const [day, setDay] = useState<TrafficDay | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [mon, setMon] = useState<TrafficMonth | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<MemberHit[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const loadNow = useCallback(async () => {
    try {
      const [i, d] = await Promise.all([api.inside(), api.trafficDay()]);
      setInside(i);
      setTodayStats(d);
      onInsideChange?.(i.count);
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash, onInsideChange]);

  useEffect(() => {
    if (view !== 'now') return;
    void loadNow();
    const t = setInterval(() => void loadNow(), REFRESH_MS);
    return () => clearInterval(t);
  }, [view, loadNow]);

  useEffect(() => {
    if (view !== 'day') return;
    setDay(null);
    api.trafficDay(date).then(setDay, (e) => flash(errorMessage(e), true));
  }, [view, date, api, flash]);

  useEffect(() => {
    if (view !== 'month') return;
    setMon(null);
    api.trafficMonth(month).then(setMon, (e) => flash(errorMessage(e), true));
  }, [view, month, api, flash]);

  // member search for check-in (debounced)
  useEffect(() => {
    const term = q.trim();
    if (!term) return setHits(null);
    const t = setTimeout(() => {
      api.searchMembers(term).then(setHits, (e) => flash(errorMessage(e), true));
    }, 250);
    return () => clearTimeout(t);
  }, [q, api, flash]);

  async function checkIn(m: MemberHit) {
    if (busy) return;
    setBusy(m.id);
    try {
      await api.checkIn(m.id);
      flash(`${m.name} 已入場`);
      setQ('');
      await loadNow();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(null);
    }
  }
  async function checkOut(visitId: string, name: string) {
    if (busy) return;
    setBusy(visitId);
    try {
      const r = await api.checkOut(visitId);
      flash(`${name} 已離場，停留 ${minutesLabel(r.stayMinutes)}`);
      await loadNow();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="staff-board ins">
      <div className="ins-head">
        <div className="ins-seg" role="tablist" aria-label="統計範圍">
          {([['now', '即時'], ['day', '單日'], ['month', '單月']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={`press${view === k ? ' on' : ''}`} onClick={() => onViewChange(k)}>{l}</button>
          ))}
        </div>
        {view === 'day' && (
          <div className="staff-day" role="group" aria-label="日期">
            <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(date, -1))} aria-label="前一天"><IconBack size={18} /></button>
            <button className="press staff-day-label" onClick={() => setDate(today)}>{date === today ? '今天' : fmtDate(date)}</button>
            <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(date, 1))} disabled={date >= today} aria-label="後一天"><IconChevron size={18} /></button>
          </div>
        )}
        {view === 'month' && (
          <div className="staff-day" role="group" aria-label="月份">
            <button className="press staff-day-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="上個月"><IconBack size={18} /></button>
            <button className="press staff-day-label" onClick={() => setMonth(today.slice(0, 7))}>{monthLabel(month)}</button>
            <button className="press staff-day-btn" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= today.slice(0, 7)} aria-label="下個月"><IconChevron size={18} /></button>
          </div>
        )}
        <span className="muted ins-note">未登記離場的會員，入場 {inside?.maxStayHours ?? 4} 小時後自動視為離場</span>
      </div>
      {view === 'now' && renderNow()}
      {view === 'day' && (day ? renderDay(day) : <Skeleton />)}
      {view === 'month' && (mon ? renderMonth(mon) : <Skeleton />)}
    </div>
  );

  // ---------- 即時 ----------
  function renderNow() {
    if (!inside || !todayStats) return <Skeleton />;
    const curve = todayStats.timeline.map((s) => s.inside);
    const labels = todayStats.timeline.map((s, i) => (i % 12 === 0 ? localTimeOf(s.at, tz) : ''));
    return (
      <div className="ins-now">
        <section className="ins-live">
          <span className="ins-live-dot" aria-hidden="true" />
          <span className="ins-kpi-title" style={{ color: 'inherit', opacity: 0.85 }}>現在館內</span>
          <span className="ins-live-num serif">{inside.count}<small>人</small></span>
          <div className="ins-live-row">
            <span><b>{todayStats.visits}</b>今日入場</span>
            <span><b>{todayStats.peak.inside}</b>今日尖峰{todayStats.peak.at ? ` ${localTimeOf(todayStats.peak.at, tz)}` : ''}</span>
            <span><b>{todayStats.uniqueMembers}</b>不重複會員</span>
          </div>
        </section>

        <section className="ins-card ins-span2">
          <div className="ins-card-head">
            <span className="serif">今日館內人數</span>
            <Delta pct={todayStats.compare.visitsChangePct} label={`入場人次 vs 上週同時段`} />
          </div>
          <AreaChart values={curve} compare={todayStats.compare.timeline} labels={labels} height={200} />
          <div className="ins-legend"><span><i className="sw line" />今天</span><span><i className="sw dash" />上週{weekdayLabel(todayStats.compare.date).slice(1)}</span></div>
        </section>

        <section className="ins-card">
          <div className="ins-card-head"><span className="serif">會員入場</span></div>
          {canCheckIn ? (
            <>
              <label className="staff-search ath-field-shell" style={{ flex: 'none' }}>
                <IconSearch size={18} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
                <span className="sr-only">搜尋會員</span>
                <input type="search" placeholder="會員姓名或手機" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <ul className="ins-hits">
                {hits?.length === 0 && <li className="muted" style={{ padding: 10, fontSize: 13 }}>找不到符合的會員</li>}
                {hits?.map((m) => (
                  <li key={m.id}>
                    <span className="staff-member-initial serif" aria-hidden="true">{m.name.charAt(0)}</span>
                    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontWeight: 500 }}>{m.name}</span>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {maskPhone(m.phone)}{m.status !== 'ACTIVE' ? ' · 已停權' : m.openVisit ? ` · ${localTimeOf(m.openVisit.enteredAt, tz)} 已入場` : ''}
                      </span>
                    </span>
                    {m.openVisit ? <span className="staff-chip tone-live">館內</span> : (
                      <button className="press staff-action strong" disabled={!!busy || m.status !== 'ACTIVE'} onClick={() => void checkIn(m)}>{busy === m.id ? '處理中…' : '入場'}</button>
                    )}
                  </li>
                ))}
              </ul>
              {!hits && <p className="muted" style={{ fontSize: 13, margin: '8px 4px' }}>輸入姓名或手機後四碼，替會員登記入場。課程報到核銷時會自動記錄入場。</p>}
            </>
          ) : <p className="muted" style={{ fontSize: 13 }}>你的角色沒有登記入場的權限。</p>}
        </section>

        <section className="ins-card ins-span2">
          <div className="ins-card-head"><span className="serif">館內名單</span><span className="staff-count">{inside.count}</span></div>
          {inside.visits.length === 0 && <p className="muted" style={{ fontSize: 14, margin: '10px 4px' }}>目前館內沒有會員。</p>}
          <ul className="ins-inside">
            {inside.visits.map((v) => (
              <li key={v.id}>
                <span className="staff-member-initial serif" aria-hidden="true">{v.member.name.charAt(0)}</span>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontWeight: 500 }}>{v.member.name}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{localTimeOf(v.enteredAt, tz)} 入場 · 已停留 {stay(v.enteredAt, now)} · {v.source === 'CLASS' ? '課程報到' : '櫃台登記'}</span>
                </span>
                {canCheckIn && <button className="press staff-action" disabled={!!busy} onClick={() => void checkOut(v.id, v.member.name)}>{busy === v.id ? '處理中…' : '離場'}</button>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  // ---------- 單日 ----------
  function renderDay(d: TrafficDay) {
    const curve = d.timeline.map((s) => s.inside);
    const labels = Array.from({ length: 96 }, (_, i) => (i % 12 === 0 ? `${String(i / 4).padStart(2, '0')}:00` : ''));
    const cmpLabel = `vs 上週${weekdayLabel(d.compare.date).slice(1)}${d.isToday ? '同時段' : ''}`;
    const busiestHour = d.hourly.reduce((b, h) => (h.entries > b.entries ? h : b), d.hourly[0]);
    return (
      <div className="ins-grid">
        <div className="ins-kpis">
          <Kpi title="入場人次" value={d.visits} unit="人次"><Delta pct={d.compare.visitsChangePct} label={cmpLabel} /></Kpi>
          <Kpi title="不重複會員" value={d.uniqueMembers} unit="位"><Delta pct={d.compare.uniqueChangePct} label={cmpLabel} /></Kpi>
          <Kpi title="尖峰館內人數" value={d.peak.inside} unit="人" sub={d.peak.at ? `出現在 ${localTimeOf(d.peak.at, tz)}` : '當天沒有入場'} />
          <Kpi title="平均停留" value={minutesLabel(d.avgStayMinutes)} sub={busiestHour.entries ? `最多人入場：${busiestHour.hour}:00–${busiestHour.hour + 1}:00` : undefined} />
        </div>
        <section className="ins-card ins-span2">
          <div className="ins-card-head"><span className="serif">館內人數變化</span><span className="muted" style={{ fontSize: 12 }}>每 15 分鐘</span></div>
          <AreaChart values={curve} compare={d.compare.timeline} labels={labels} />
          <div className="ins-legend"><span><i className="sw line" />{fmtDate(d.date)}</span><span><i className="sw dash" />{fmtDate(d.compare.date)}</span></div>
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><span className="serif">每小時入場</span></div>
          <Bars items={HOURS.map((h) => ({ label: h % 3 === 0 ? String(h) : '', value: d.hourly[h].entries, title: `${h}:00–${h + 1}:00 · ${d.hourly[h].entries} 人次` }))} highlight={HOURS.indexOf(busiestHour.hour)} />
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><span className="serif">入場方式</span></div>
          <Split a={d.sources.CLASS} b={d.sources.COUNTER} aLabel="課程報到" bLabel="櫃台登記" />
          <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>課程報到：教練／櫃台核銷預約時自動記錄。櫃台登記：自主訓練等由櫃台登記入場。</p>
        </section>
      </div>
    );
  }

  // ---------- 單月 ----------
  function renderMonth(m: TrafficMonth) {
    const cmpLabel = m.compare.sameSpan ? '與上月同期' : `vs ${Number(m.compare.month.slice(5))} 月`;
    const busiestIdx = m.busiestDay ? m.daily.findIndex((d) => d.date === m.busiestDay!.date) : undefined;
    const heatMax = Math.max(0.1, ...m.weekdayHour.flat());
    const totalMembers = m.newMembers + m.returningMembers;
    return (
      <div className="ins-grid">
        <div className="ins-kpis">
          <Kpi title="總入場人次" value={m.visits.toLocaleString()} unit="人次"><Delta pct={m.compare.visitsChangePct} label={cmpLabel} /></Kpi>
          <Kpi title="不重複會員" value={m.uniqueMembers} unit="位"><Delta pct={m.compare.uniqueChangePct} label={cmpLabel} /></Kpi>
          <Kpi title="日平均" value={m.avgPerDay} unit="人次" sub={`${m.isCurrent ? `本月已過 ${m.daysElapsed} 天` : `共 ${m.daysElapsed} 天`} · 平均停留 ${minutesLabel(m.avgStayMinutes)}`} />
          <Kpi title="最忙的一天" value={m.busiestDay ? fmtShort(m.busiestDay.date) : '–'} sub={m.busiestDay ? `${weekdayLabel(m.busiestDay.date)} · ${m.busiestDay.visits} 人次 · 尖峰 ${m.peak.inside} 人` : '本月沒有入場'} />
        </div>
        <section className="ins-card ins-span2">
          <div className="ins-card-head"><span className="serif">每日入場人次</span><span className="muted" style={{ fontSize: 12 }}>滑過長條看當天數字</span></div>
          <Bars
            height={200}
            highlight={busiestIdx}
            items={m.daily.map((d) => ({
              label: Number(d.date.slice(8)) % 5 === 1 || d.date.endsWith('-01') ? String(Number(d.date.slice(8))) : '',
              value: d.visits,
              muted: d.future,
              title: `${fmtShort(d.date)} ${weekdayLabel(d.date)} · ${d.visits} 人次 · ${d.uniqueMembers} 位會員 · 尖峰 ${d.peak} 人`,
            }))}
          />
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><span className="serif">新會員與回訪</span></div>
          <Split a={m.returningMembers} b={m.newMembers} aLabel="回訪會員" bLabel="本月首次入館" />
          <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>共 {totalMembers} 位會員本月有入館紀錄。</p>
          <div className="ins-card-head" style={{ marginTop: 18 }}><span className="serif">入場方式</span></div>
          <Split a={m.sources.CLASS} b={m.sources.COUNTER} aLabel="課程報到" bLabel="櫃台登記" />
        </section>
        <section className="ins-card ins-span2">
          <div className="ins-card-head"><span className="serif">熱門時段</span><span className="muted" style={{ fontSize: 12 }}>平均每次的入場人次（星期 × 時段）</span></div>
          <div className="ins-heat" role="table" aria-label="熱門時段">
            <div role="row" className="ins-heat-row">
              <span />
              {HOURS.map((h) => <span key={h} className="ins-heat-h">{h % 2 === 0 ? h : ''}</span>)}
            </div>
            {WEEK_ROWS.map((wd) => (
              <div role="row" key={wd} className="ins-heat-row">
                <span className="ins-heat-d">週{WEEK_NAMES[wd]}</span>
                {HOURS.map((h) => {
                  const v = m.weekdayHour[wd][h];
                  return <span key={h} role="cell" className="ins-heat-cell" title={`週${WEEK_NAMES[wd]} ${h}:00 · 平均 ${v} 人次`} style={{ ['--a' as string]: (v / heatMax).toFixed(3) }} />;
                })}
              </div>
            ))}
            <div className="ins-heat-scale"><span>少</span><i /><span>多</span></div>
          </div>
        </section>
        <section className="ins-card">
          <div className="ins-card-head"><span className="serif">本月常客</span></div>
          {m.topMembers.length === 0 && <p className="muted" style={{ fontSize: 14 }}>本月沒有入館紀錄。</p>}
          <ol className="ins-top">
            {m.topMembers.map((t, i) => (
              <li key={t.id}>
                <span className="ins-rank serif">{i + 1}</span>
                <span style={{ flex: 1 }}>{t.name}</span>
                <span className="ins-top-bar"><span style={{ width: `${(t.visits / m.topMembers[0].visits) * 100}%` }} /></span>
                <b>{t.visits} 次</b>
              </li>
            ))}
          </ol>
        </section>
      </div>
    );
  }
}

function Skeleton() {
  return (
    <div className="ins-grid">
      <div className="ins-kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 120, borderRadius: 20 }} />)}</div>
      <div className="skeleton ins-span2" style={{ height: 280, borderRadius: 20 }} />
    </div>
  );
}
