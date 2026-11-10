'use client';

import { useId, useMemo, useState } from 'react';
import { money, type Workspace } from '../sales/types';
import { overviewBreakdowns, type Breakdown } from './overviewData';

type Destination = 'leads' | 'inbox' | 'renewals';
const sum = (items: Breakdown[]) => items.reduce((total, row) => total + row.value, 0);
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** Same source-backed React/SVG approach as the existing staff traffic screen.
 * No chart fixture or client-side revenue inference; all plotted days come from metrics.trend.
 */
function DailyChart({ rows, metric, title, unit, color }: {
  rows: { date: string; visits: number; revenue: string }[];
  metric: 'visits' | 'revenue'; title: string; unit: string; color: string;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const values = rows.map(row => Number(row[metric]));
  const total = values.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...values);
  const scale = 10 ** Math.floor(Math.log10(max));
  const roundedTop = Math.ceil(max / scale) * scale;
  const top = metric === 'visits' ? Math.max(2, Math.ceil(roundedTop / 2) * 2) : roundedTop;
  const format = (value: number) => metric === 'revenue' ? money(value) : `${value.toLocaleString('zh-TW')} 人次`;
  const tick = (value: number) => value >= 10000 ? `${Number((value / 10000).toFixed(1))}萬` : value.toLocaleString('zh-TW');
  const left = 54, plotWidth = 414, bottom = 166, plotHeight = 148;
  const cell = plotWidth / Math.max(1, rows.length);
  const active = selected === null ? null : rows[selected];
  const id = useId();
  return <section className="ops-daily" aria-labelledby={id}>
    <div className="ops-plot-heading"><h3 id={id}>{title}</h3><span>{unit}</span></div>
    <div className="ops-period-total"><strong>{metric === 'revenue' ? money(total) : total.toLocaleString('zh-TW')}</strong><span>{metric === 'visits' ? '人次' : ''} · 所選期間合計</span></div>
    <div className="ops-plot" tabIndex={0} role="group" aria-label={`${title}，${rows.length} 天。左右方向鍵查看每日數字。`}
      onFocus={() => setSelected(rows.length - 1)} onBlur={() => setSelected(null)}
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        setSelected(index => event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, (index ?? rows.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1))));
      }} onPointerLeave={() => setSelected(null)}>
      <svg viewBox="0 0 480 180" aria-hidden="true">
        {[0, .5, 1].map(part => <g key={part}>
          <line x1={left} x2={468} y1={bottom - plotHeight * part} y2={bottom - plotHeight * part} className="ops-gridline" />
          <text x={left - 8} y={bottom - plotHeight * part + 5} textAnchor="end" className="ops-axis">{tick(top * part)}</text>
        </g>)}
        {rows.map((row, index) => <g key={row.date}>
          <rect x={left + index * cell + cell * .18} y={bottom - values[index] / top * plotHeight} width={cell * .64} height={values[index] / top * plotHeight}
            rx={Math.min(4, cell * .1)} fill={color} className={selected === index ? 'ops-bar is-selected' : 'ops-bar'} />
          <rect x={left + index * cell} y={12} width={cell} height={154} fill="transparent" onPointerEnter={() => setSelected(index)} onClick={() => setSelected(index)} />
        </g>)}
      </svg>
      <div className="ops-date-axis"><span>{shortDate(rows[0].date)}</span><span>{shortDate(rows[Math.floor((rows.length - 1) / 2)].date)}</span><span>{shortDate(rows[rows.length - 1].date)}</span></div>
      <div className="ops-chart-readout" aria-live="polite">{active ? <><b>{shortDate(active.date)}</b><span>{format(Number(active[metric]))}{selected === rows.length - 1 ? ' · 今日截至更新時間' : ''}</span></> : total === 0 ? '此期間尚無紀錄' : '觸碰長條或使用左右鍵查看每日數值'}</div>
    </div>
  </section>;
}

function BreakdownBars({ rows, unit }: { rows: Breakdown[]; unit: string }) {
  const total = sum(rows);
  return <ul className="ops-breakdown">
    {rows.map(row => <li key={row.label}>
      <div><span>{row.label}</span><b>{row.value.toLocaleString('zh-TW')} <small>{unit}</small><em>{total ? `${Math.round(row.value / total * 100)}%` : '—'}</em></b></div>
      <span className="ops-track" aria-hidden="true"><i style={{ width: `${total ? row.value / total * 100 : 0}%`, backgroundColor: row.color }} /></span>
    </li>)}
  </ul>;
}

function RequestRing({ rows }: { rows: Breakdown[] }) {
  const total = sum(rows), radius = 62, perimeter = 2 * Math.PI * radius;
  let offset = 0;
  return <div className="ops-request-composition">
    <div className="ops-ring" role="img" aria-label={`TO 申請共 ${total} 件，${rows.map(row => `${row.label} ${row.value} 件`).join('、')}`}>
      <svg viewBox="0 0 164 164" aria-hidden="true">
        <circle cx="82" cy="82" r={radius} fill="none" stroke="var(--lineSoft)" strokeWidth="18" />
        {rows.map(row => {
          const length = total ? row.value / total * perimeter : 0, start = offset;
          offset += length;
          return length > 0 ? <circle key={row.label} cx="82" cy="82" r={radius} fill="none" stroke={row.color} strokeWidth="18"
            strokeDasharray={`${length} ${perimeter - length}`} strokeDashoffset={-start} transform="rotate(-90 82 82)" /> : null;
        })}
      </svg>
      <span><strong>{total}</strong><small>申請總件數</small></span>
    </div>
    <ul className="ops-ring-legend">{rows.map(row => <li key={row.label}>
      <i style={{ backgroundColor: row.color }} aria-hidden="true" /><span>{row.label}</span><b>{row.value}<small> 件</small></b>
    </li>)}</ul>
  </div>;
}

export default function OperationsCharts({ data, onNavigate }: { data: Workspace; onNavigate: (view: Destination) => void }) {
  const [period, setPeriod] = useState<7 | 30>(7);
  const groups = useMemo(() => overviewBreakdowns(data), [data]);
  const trend = data.metrics?.trend;
  const rows = trend?.days.slice(-period) ?? [];
  const trendAvailable = rows.length === period && rows.every(row => Number.isFinite(Number(row.revenue)) && Number.isFinite(row.visits));
  return <div className="ops-charts" aria-label="主管營運圖表">
    <section className="sal-panel ops-trend-card" aria-labelledby="ops-trends-title">
      <div className="ops-card-heading">
        <div><h2 id="ops-trends-title">入館與實收趨勢</h2><p>{trend ? `${shortDate(rows[0]?.date ?? trend.from)}–${shortDate(trend.through)} · ${trend.timezone} · 含今日，今日尚未結束` : '依入館登記與 POS 收款紀錄'}</p></div>
        <div className="ops-period-control" role="group" aria-label="入館與實收趨勢期間">
          {([7, 30] as const).map(days => <button key={days} type="button" aria-pressed={period === days} onClick={() => setPeriod(days)}>近 {days} 天</button>)}
        </div>
      </div>
      {trendAvailable ? <div className="ops-trend-plots" key={period}>
        <DailyChart rows={rows} metric="visits" title="每日入館" unit="人次" color="#805e43" />
        <DailyChart rows={rows} metric="revenue" title="每日實收" unit="NT$" color="#a48a58" />
      </div> : <p className="ops-empty">尚未取得每日統計；目前的總覽數字仍可查看。</p>}
      <details className="ops-source"><summary>統計口徑與每日數據</summary>
        <p>來源：本館入館登記（visit.entered_at）與 POS 交易（sale.created_at、sale.total）。入館以登記人次計算，不是不重複會員數；實收為 POS 記錄金額，不含僅簽約或尚未記錄的款項。兩張圖各自從零起算，單位及刻度不同。</p>
        {trendAvailable && <div className="ops-table-scroll"><table><caption>所選 {period} 天每日統計</caption><thead><tr><th scope="col">日期</th><th scope="col">入館人次</th><th scope="col">實收 NT$</th></tr></thead><tbody>{rows.map(row => <tr key={row.date}><th scope="row">{row.date}</th><td>{row.visits}</td><td>{money(row.revenue)}</td></tr>)}</tbody></table></div>}
      </details>
    </section>
    <section className="sal-panel ops-status-card" aria-labelledby="ops-leads-title">
      <div className="ops-card-heading"><div><h2 id="ops-leads-title">名單狀態分布</h2><p>目前本館全部名單 · {sum(groups.leads)} 筆</p></div><button className="ops-link" onClick={() => onNavigate('leads')}>查看名單 →</button></div>
      <BreakdownBars rows={groups.leads} unit="筆" />
      <p className="ops-footnote">新名單未聯絡者獨立計算、不重複列入未預約；此圖為目前狀態，非轉換率漏斗。</p>
    </section>
    <section className="sal-panel ops-to-card" aria-labelledby="ops-to-title">
      <div className="ops-card-heading"><div><h2 id="ops-to-title">TO 審核分布</h2><p>目前本館全部申請</p></div><button className="ops-link" onClick={() => onNavigate('inbox')}>處理申請 →</button></div>
      <RequestRing rows={groups.requests} />
      <p className="ops-footnote">{sum(groups.requests) === 0 ? '目前沒有 TO 申請。' : '已核准與已使用分開計算，依申請目前狀態統計。'}</p>
    </section>
    <section className="sal-panel ops-renewal-card" aria-labelledby="ops-renewals-title">
      <div className="ops-card-heading"><div><h2 id="ops-renewals-title">合約到期分布</h2><p>未來一個月 · 有效及暫停中合約</p></div><button className="ops-link" onClick={() => onNavigate('renewals')}>續約追蹤 →</button></div>
      <div className="ops-renewal-body"><div className="ops-renewal-total"><strong>{sum(groups.renewals)}</strong><span>份合約待追蹤</span></div><BreakdownBars rows={groups.renewals} unit="份" /></div>
      <p className="ops-footnote">7 天內包含今日到期；同一會員的不同合約分別計算。來源與「續約追蹤」清單一致。</p>
    </section>
  </div>;
}
