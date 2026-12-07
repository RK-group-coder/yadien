'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SearchSelect from '../components/SearchSelect';
import { ApiError } from '../member/api';
import { localDateOf } from '../member/format';
import { errorMessage } from '../member/errors';
import type { StaffApiConfig } from '../staff/staffApi';
import { createPayrollApi, type PayrollItem, type PayrollMonth, type PayrollRule } from './payrollApi';
import { payrollCsvCell, payrollRateValue, shiftPayrollMonth } from './payrollFormatting';
import './payroll.css';

const money = (value: number) => `NT$ ${new Intl.NumberFormat('zh-TW').format(value)}`;
function payrollError(error: unknown) {
  if (error instanceof ApiError && !['NETWORK', 'FORBIDDEN', 'STAFF_AUTH_REQUIRED'].includes(error.code) && error.status < 500) return error.message;
  return errorMessage(error);
}
function timestamp(value: string, timezone: string) {
  return new Intl.DateTimeFormat('zh-TW', { timeZone: timezone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
}
function status(item: PayrollItem) {
  return item.settlement ? '已結算' : item.configured ? '待結算' : '待設定費率';
}

export default function ManagerPayroll({ config, timezone }: { config: StaffApiConfig; timezone: string }) {
  const api = useMemo(() => createPayrollApi(config), [config.apiUrl, config.tenantId, config.branchId, config.staffId]); // eslint-disable-line react-hooks/exhaustive-deps
  const currentMonth = localDateOf(new Date(), timezone).slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<PayrollMonth | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [rateDirty, setRateDirty] = useState(false);
  const busyRef = useRef(false);
  const [confirm, setConfirm] = useState<{ item: PayrollItem; month: string } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true); setData(null);
    api.month(month, abort.signal).then(next => {
      if (!abort.signal.aborted) { setData(next); setLoading(false); }
    }).catch(reason => {
      if (!abort.signal.aborted) { setError(payrollError(reason)); setLoading(false); }
    });
    return () => abort.abort();
  }, [api, month, revision]);
  useEffect(() => {
    if (confirm && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!confirm) confirmTrigger.current?.focus({ preventScroll: true });
  }, [confirm]);

  const selected = data?.coaches.find(item => item.coach.id === selectedId) ?? data?.coaches[0] ?? null;
  const visible = data?.coaches.filter(item => item.coach.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) ?? [];
  const configured = data?.coaches.filter(item => item.settlement || item.configured) ?? [];
  const settledCount = data?.coaches.filter(item => item.settlement).length ?? 0;
  const total = configured.reduce((sum, item) => sum + (item.settlement ?? item.preview).total, 0);
  const monthOptions = Array.from(new Set([month, ...Array.from({ length: 25 }, (_, index) => shiftPayrollMonth(currentMonth, -index))])).sort().reverse();
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  function changeMonth(next: string) {
    if (busyRef.current) return;
    setMonth(next); setNotice(''); setError(''); setSelectedId(''); setQuery('');
  }
  async function saveRule(coachId: string, rule: Omit<PayrollRule, 'updatedAt'>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    try {
      await api.saveRule(coachId, rule);
      setNotice('費率已儲存，未結算月份的試算已更新。'); refresh();
    } catch (reason) { setError(payrollError(reason)); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function finalize() {
    if (!confirm || !acknowledged || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    try {
      await api.finalize(confirm.item.coach.id, confirm.month, confirm.item.preview.previewToken);
      setNotice(`${confirm.item.coach.name} ${confirm.month} 已完成結算，結果已鎖定；尚未執行付款。`);
      setConfirm(null); refresh();
    } catch (reason) {
      setError(payrollError(reason));
      // Always reload after a rejected confirmation: attendance or rates may have changed.
      setConfirm(null); refresh();
    } finally { busyRef.current = false; setBusy(false); }
  }
  function exportCsv() {
    if (!data) return;
    const rows: (string | number)[][] = [['月份', '教練', '狀態', '本館每月固定金額', '有效堂數', '每堂費', '堂數費用', '核銷人次', '每人次費', '人次費用', '合計', '結算時間']];
    for (const item of data.coaches) {
      const amounts = item.settlement ?? item.preview;
      rows.push([data.month, item.coach.name, status(item), item.configured || item.settlement ? amounts.baseSalary : '', amounts.sessionCount,
        item.settlement?.perSession ?? item.rule?.perSession ?? '', item.configured || item.settlement ? amounts.sessionAmount : '', amounts.attendeeCount,
        item.settlement?.perAttendee ?? item.rule?.perAttendee ?? '', item.configured || item.settlement ? amounts.attendeeAmount : '', item.configured || item.settlement ? amounts.total : '', item.settlement?.finalizedAt ?? '']);
    }
    const blob = new Blob(['\uFEFF' + rows.map(row => row.map(payrollCsvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `教練月底結算_${data.month}.csv`;
    document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="manager-payroll" aria-labelledby="payroll-title">
    <header className="staff-page-head"><h1 className="serif" id="payroll-title">月底結算</h1><p className="muted">教練課費與薪資 · 核對費率、試算與鎖定每月紀錄</p></header>
    <div className="staff-toolbar payroll-toolbar">
      <div className="payroll-month" role="group" aria-label="結算月份">
        <button className="press staff-action" type="button" aria-label="上一個月" disabled={busy || loading} onClick={() => changeMonth(shiftPayrollMonth(month, -1))}>‹</button>
        <SearchSelect aria-label="結算月份" value={month} disabled={busy} onChange={event => changeMonth(event.target.value)}>
          {monthOptions.map(value => <option key={value} value={value}>{value.replace('-', ' 年 ')} 月{value === currentMonth ? ' · 本月試算' : ''}</option>)}
        </SearchSelect>
        <button className="press staff-action" type="button" aria-label="下一個月" disabled={busy || loading || month >= currentMonth} onClick={() => changeMonth(shiftPayrollMonth(month, 1))}>›</button>
      </div>
      <button className="press staff-action" type="button" disabled={busy || loading} onClick={() => { setError(''); refresh(); }}>重新整理</button>
      <button className="press staff-action" type="button" disabled={!data || loading || busy} onClick={exportCsv}>匯出 CSV</button>
    </div>
    <div className="staff-board payroll-content" aria-busy={loading}>
      {error && <div className="payroll-message error" role="alert">{error}</div>}
      {notice && <div className="payroll-message" role="status">{notice}</div>}
      <div className="payroll-policy"><strong>結算口徑</strong><p>依 {data?.timezone ?? timezone} 的課程月份計算：僅納入已結束、未停課，且至少一筆已核銷報到的課程；人次只計已核銷紀錄。本館每月固定金額＋堂數課費＋核銷人次費用，不包含稅務、扣款或付款。</p>
        {data?.policy && <small>{data.policy}</small>}
        <small>本月為即時試算；月份結束後才可確認。已結算紀錄固定保存，不隨之後的費率或報到異動重算。</small>
        <small>費率與結算僅限本分館；跨館教練須分別設定與核對，不自動合併。請確認固定金額的分館分攤，避免重複計入基本薪資。</small>
      </div>
      {loading ? <div className="payroll-empty" role="status">正在載入 {month} 結算資料…</div> : data && <>
        <div className="payroll-metrics">
          <div><span>已設定費率的合計</span><strong>{money(total)}</strong><small>含已結算與待結算；未設定費率者不計入</small></div>
          <div><span>結算完成</span><strong>{settledCount}<em> / {data.coaches.length} 位</em></strong><small>{data.canFinalize ? '已結束月份，可逐位確認' : '本月尚未結束，僅供試算'}</small></div>
          <div><span>費率待設定</span><strong>{data.coaches.filter(item => !item.configured && !item.settlement).length}<em> 位</em></strong><small>未設定費率不會視為零薪資</small></div>
        </div>
        {data.coaches.length === 0 ? <div className="payroll-empty">本分館尚無可結算的教練。</div> : <div className="payroll-grid">
          <aside className="payroll-list" aria-label="教練結算清單">
            <label className="payroll-search"><span className="sr-only">搜尋教練</span><input type="search" placeholder="搜尋教練姓名" value={query} onChange={event => setQuery(event.target.value)} /></label>
            <ul>{visible.map(item => <li key={item.coach.id}><button type="button" className={`press payroll-coach${selected?.coach.id === item.coach.id ? ' is-selected' : ''}`} disabled={busy} aria-pressed={selected?.coach.id === item.coach.id} onClick={() => setSelectedId(item.coach.id)}>
              <span className="payroll-coach-top"><strong>{item.coach.name}</strong><small className={`payroll-badge${item.settlement ? ' settled' : ''}`}>{status(item)}</small></span>
              <span className="payroll-coach-meta">{item.coach.type === 'STAFF' ? '正職教練' : '合作教練'} · {(item.settlement ?? item.preview).sessionCount} 堂 · {(item.settlement ?? item.preview).attendeeCount} 人次</span>
              <b>{item.configured || item.settlement ? money((item.settlement ?? item.preview).total) : '尚未試算金額'}</b>
            </button></li>)}</ul>
            {visible.length === 0 && <p className="payroll-empty">找不到符合的教練。</p>}
          </aside>
          {selected && <article className="payroll-detail">
            <header className="payroll-detail-head"><div><small>{month} · {selected.coach.type === 'STAFF' ? '正職' : '合作'}</small><h2>{selected.coach.name}</h2></div><span className={`payroll-badge${selected.settlement ? ' settled' : ''}`}>{status(selected)}</span></header>
            <Breakdown item={selected} />
            <p className="payroll-cutoff">{selected.settlement ? `結算時間：${timestamp(selected.settlement.finalizedAt, selected.settlement.timezone)}` : `資料截止：${timestamp(selected.preview.cutoffAt, data.timezone)}`}</p>
            {selected.settlement ? <div className="payroll-lock">本月紀錄已鎖定，教練端可查看同一份結算結果。這是薪資紀錄，不代表款項已支付。<p>本次封存規則：{selected.settlement.policy}</p></div> : <>
              <RateForm key={`${selected.coach.id}:${selected.rule?.updatedAt ?? ''}:${revision}`} item={selected} busy={busy} onDirtyChange={setRateDirty} onSave={rule => saveRule(selected.coach.id, rule)} />
              <div className="payroll-finalize"><p>{!selected.configured ? '請先設定並儲存三項費率，再確認金額。' : rateDirty ? '有尚未儲存的費率，請先儲存後再確認結算。' : !data.canFinalize ? '本月尚未結束，暫不提供確認結算。' : '核對金額後即可鎖定本月紀錄；確認後無法修改。'}</p>
                <button ref={confirmTrigger} type="button" className="press staff-action strong" disabled={!data.canFinalize || !selected.configured || rateDirty || busy} onClick={() => { setAcknowledged(false); setConfirm({ item: selected, month: data.month }); }}>確認結算</button>
              </div>
            </>}
          </article>}
        </div>}
      </>}
      {!loading && !data && <button className="press staff-action" type="button" onClick={() => { setError(''); refresh(); }}>重試載入</button>}
    </div>
    {confirm && <dialog ref={dialog} className="payroll-dialog" aria-labelledby="payroll-confirm-title" onCancel={event => { event.preventDefault(); if (!busyRef.current) setConfirm(null); }}>
      <h2 id="payroll-confirm-title">確認 {confirm.month} 結算</h2>
      <p>{confirm.item.coach.name} · 此動作會固定保存費率、堂數、人次與金額。</p>
      <Breakdown item={confirm.item} />
      <label className="payroll-ack"><input type="checkbox" checked={acknowledged} disabled={busy} onChange={event => setAcknowledged(event.target.checked)} /><span>我已核對以上金額，了解結算後無法修改，且此操作不會執行付款。</span></label>
      <div className="payroll-dialog-actions"><button type="button" autoFocus className="press staff-action" disabled={busy} onClick={() => setConfirm(null)}>返回核對</button><button type="button" className="press staff-action strong" disabled={!acknowledged || busy} onClick={() => void finalize()}>{busy ? '正在結算…' : '確認並鎖定'}</button></div>
    </dialog>}
  </section>;
}

function Breakdown({ item }: { item: PayrollItem }) {
  const amounts = item.settlement ?? item.preview;
  const rates = item.settlement ?? item.rule;
  const ready = !!item.settlement || item.configured;
  return <dl className="payroll-breakdown">
    <div><dt>本館每月固定金額</dt><dd>{ready ? money(amounts.baseSalary) : '未設定'}</dd></div>
    <div><dt>堂數課費<small>{amounts.sessionCount} 堂 × {rates ? money(rates.perSession) : '未設定'}</small></dt><dd>{ready ? money(amounts.sessionAmount) : '—'}</dd></div>
    <div><dt>核銷人次費用<small>{amounts.attendeeCount} 人次 × {rates ? money(rates.perAttendee) : '未設定'}</small></dt><dd>{ready ? money(amounts.attendeeAmount) : '—'}</dd></div>
    <div className="payroll-total"><dt>{item.settlement ? '已結算金額' : '試算合計'}</dt><dd>{ready ? money(amounts.total) : '待設定費率'}</dd></div>
  </dl>;
}

function RateForm({ item, busy, onSave, onDirtyChange }: { item: PayrollItem; busy: boolean; onSave: (rule: Omit<PayrollRule, 'updatedAt'>) => Promise<void>; onDirtyChange: (dirty: boolean) => void }) {
  const [values, setValues] = useState({ baseSalary: item.rule ? String(item.rule.baseSalary) : '', perSession: item.rule ? String(item.rule.perSession) : '', perAttendee: item.rule ? String(item.rule.perAttendee) : '' });
  const [error, setError] = useState('');
  const fields = [['baseSalary', '本館每月固定金額', 'NT$ / 月'], ['perSession', '每堂課費', 'NT$ / 堂'], ['perAttendee', '核銷人次費', 'NT$ / 人次']] as const;
  const dirty = !item.rule || fields.some(([key]) => values[key] !== String(item.rule?.[key]));
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  return <form className="payroll-rates" onSubmit={event => {
    event.preventDefault();
    if (busy) return;
    const baseSalary = payrollRateValue(values.baseSalary), perSession = payrollRateValue(values.perSession), perAttendee = payrollRateValue(values.perAttendee);
    if (baseSalary === null || perSession === null || perAttendee === null) { setError('三項費率皆須填寫新臺幣非負整數；不適用的項目請明確填入 0。'); return; }
    setError(''); void onSave({ baseSalary, perSession, perAttendee });
  }}>
    <h3>計算費率</h3><p>適用於這位教練在本分館的所有未結算月份。修改不會回寫已結算紀錄；無該項費用請填 0。</p>
    <div className="payroll-rate-fields">{fields.map(([key, label, unit]) => <label key={key}><span>{label}</span><input type="text" inputMode="numeric" pattern="[0-9]+" required autoComplete="off" value={values[key]} disabled={busy} onChange={event => setValues(previous => ({ ...previous, [key]: event.target.value }))} /><small>{unit}</small></label>)}</div>
    {error && <p className="payroll-form-error" role="alert">{error}</p>}
    {dirty && item.configured && <p className="payroll-unsaved">上方金額仍依已儲存費率計算；請先儲存變更再結算。</p>}
    <button type="submit" className="press staff-action" disabled={busy || !dirty}>{busy ? '處理中…' : '儲存費率並重新試算'}</button>
  </form>;
}
