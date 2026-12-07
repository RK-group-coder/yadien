"use client";
import { useMemo, useState } from 'react';
import { leadInsights } from './calculateLeadInsights';
import { contactTime } from './ContactHistory';
import type { Lead } from './types';

export default function LeadInsights({ leads, refreshedAt, manager, stale, onContacts }: {
  leads: Lead[]; refreshedAt: string; manager: boolean; stale: boolean;
  onContacts: (mode: 'following' | 'stale') => void;
}) {
  const [days, setDays] = useState<7 | 30>(7);
  const stats = useMemo(() => leadInsights(leads, days, Date.parse(refreshedAt)), [leads, days, refreshedAt]);
  const max = Math.max(1, ...stats.trend.flatMap(d => [d.contacts, d.signed]));
  return <section className="sal-lead-insights" aria-label="名單數據總覽">
    <div className="sal-insight-heading"><div><h2>名單數據總覽</h2><p>{manager ? '本館可見名單' : '本人負責名單'} · {stats.total} 筆 · 不含尚未聯絡的新名單池</p></div>
      <div className="sal-insight-controls"><div role="group" aria-label="數據期間">{([7, 30] as const).map(n => <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>近 {n} 天</button>)}</div>
        <small className={stale ? 'sal-stale-data' : ''}>{stale ? '更新失敗，顯示上次資料' : '每 20 秒更新（頁面開啟時）'} · {contactTime(refreshedAt)}</small>
      </div>
    </div>
    <div className="sal-insight-kpis">
      <article><h3>近 {days} 天聯絡紀錄</h3><strong>{stats.attempts}<small> 次</small></strong><p>涵蓋 {stats.contactedLeads} 筆名單 · 已註記接通 {stats.connected} 次</p></article>
      <article><h3>近 {days} 天簽約成交</h3><strong>{stats.signed}<small> 筆</small></strong><p>累計成交名單 {stats.converted} 筆 · 簽約不等同收款</p></article>
      <article><h3>目前追蹤中</h3><strong>{stats.following}<small> 筆</small></strong><p>{stats.due} 筆已到追蹤時間 · {stats.noSchedule} 筆未安排時間</p></article>
    </div>
    <div className="sal-insight-bottom">
      <figure className="sal-insight-trend"><figcaption>每日聯絡與簽約 <span><i /> 聯絡次數 <i /> 簽約筆數</span></figcaption>
        <div className="sal-insight-chart" role="img" aria-label={`近 ${days} 天每日聯絡次數與簽約筆數；各日期的完整數值可在下方數據明細查看。`}>
          {stats.trend.map((d, i) => <div className="sal-insight-day" key={d.date} title={`${d.date}：聯絡 ${d.contacts} 次、簽約 ${d.signed} 筆`}>
            <div className="sal-insight-bars"><i style={{ height: `${d.contacts / max * 100}%` }} /><i style={{ height: `${d.signed / max * 100}%` }} /></div>
            <small>{days === 7 || i === 0 || i === days - 1 || i % 7 === 0 ? d.date.slice(5).replace('-', '/') : ''}</small>
          </div>)}
        </div>
        <small>共同刻度 0–{max}；本日尚未結束。</small>
        <details className="sal-insight-method"><summary>數據明細與計算方式</summary>
          <p>來源：本系統名單、聯絡紀錄及已簽合約。聯絡以事件計次，名單數去重；簽約依簽署日期計算。期間含今天，依台北日期統計；追蹤中為目前狀態。上方總覽不受下方名單搜尋與狀態篩選影響。</p>
          {!!stats.legacyConverted && <p>{stats.legacyConverted} 筆既有成交名單缺少本系統簽約日期，僅計入累計成交，不列入期間簽約。</p>}
          <table><thead><tr><th>日期</th><th>聯絡次數</th><th>簽約筆數</th></tr></thead><tbody>{stats.trend.map(d => <tr key={d.date}><td>{d.date}</td><td>{d.contacts}</td><td>{d.signed}</td></tr>)}</tbody></table>
        </details>
      </figure>
      <aside className="sal-insight-actions"><h3>追蹤提醒</h3>
        <p>{stats.stale21 ? `${stats.stale21} 筆未預約／追蹤中名單已 21 天未聯繫，或尚無聯絡紀錄。` : '目前沒有 21 天未聯繫或從未聯繫的待聯絡名單。'}</p>
        <button onClick={() => onContacts('stale')}>查看待聯絡名單 →</button>
        <button className="sal-text-button" onClick={() => onContacts('following')}>查看追蹤中名單 →</button>
      </aside>
    </div>
  </section>;
}
