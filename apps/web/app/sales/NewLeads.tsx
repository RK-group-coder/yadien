"use client";
import { useState, type FormEvent } from 'react';
import SearchSelect from '../components/SearchSelect';
import { SourceBadge, SourceField } from './LeadSource';
import ContactHistory from './ContactHistory';
import { isPendingIntake, sourceName, time, type Lead } from './types';

/** Supervisor-only intake. Allocation remains deliberately unavailable until its rules are supplied. */
export default function NewLeads({ leads, selectedId, onSelect, busy, onCreate, onSave, onContact }: {
  leads: Lead[]; selectedId: string; onSelect: (id: string) => void; busy: boolean;
  onCreate: () => void; onSave: (id: string, data: unknown) => Promise<boolean>;
  onContact: (id: string) => void;
}) {
  const [query, setQuery] = useState(''), [source, setSource] = useState('ALL');
  const pending = leads.filter(isPendingIntake);
  const visible = pending.filter(l => `${l.name} ${l.phone} ${l.email ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()) && (source === 'ALL' || (l.source ?? 'UNKNOWN') === source));
  const selected = visible.find(l => l.id === selectedId);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected) return;
    const data: Record<string, unknown> = Object.fromEntries(new FormData(e.currentTarget));
    if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'contacted') {
      if (!window.confirm('確認已實際聯絡此名單？將儲存目前來源與備註，並移至名單資訊。')) return;
      data.contacted = true;
    }
    if (!data.source) delete data.source;
    void onSave(selected.id, data);
  }
  return <>
    <div className="sal-intake-intro">
      <div><p className="sal-eyebrow">NEW CONTACTS</p><h2>尚未聯絡的新名單 <span>{pending.length}</span></h2><p>集中整理新取得的資料，與既有談單名單分開管理。</p></div>
      <div className="sal-allocation-placeholder"><strong>名單分配</strong><span>規則待補 · 尚未開放</span><button disabled aria-describedby="allocation-note">分配名單（待補）</button></div>
    </div>
    <p id="allocation-note" className="sal-note">新名單目前由主管管理，尚未指派給銷售專員。分配方式與規則確認後再啟用。</p>
    <div className="sal-toolbar">
      <label className="sal-search ath-field-shell"><input aria-label="搜尋新名單" placeholder="搜尋姓名、電話或 Email" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <SearchSelect aria-label="新名單來源篩選" value={source} onChange={e => setSource(e.target.value)}>
        <option value="ALL">所有來源</option>
        {Object.entries(sourceName).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        {pending.some(l => !l.source) && <option value="UNKNOWN">未標註</option>}
      </SearchSelect>
      <button className="sal-primary" disabled={busy} onClick={onCreate}>＋ 新增未聯絡名單</button>
    </div>
    <div className="sal-crm-grid sal-intake-grid">
      <div className="sal-record-list" aria-label="尚未聯絡名單">
        {visible.map(l => <button key={l.id} className={l.id === selectedId ? 'selected' : ''} onClick={() => onSelect(l.id)}>
          <div><b>{l.name}</b><span className="sal-badge">未聯絡</span></div><p className="sal-phone">{l.phone}</p>
          <SourceBadge source={l.source} /><small>取得於 {time(l.createdAt)}</small>
        </button>)}
        {!visible.length && <div className="sal-empty">{pending.length ? '沒有符合搜尋條件的新名單。' : '目前沒有尚未聯絡的新名單。'}</div>}
      </div>
      <section className="sal-panel sal-detail">
        {selected ? <>
          <div className="sal-detail-heading"><div className="sal-avatar">{selected.name.slice(0, 1)}</div><div><h2>{selected.name}</h2><p className="sal-phone">{selected.phone}</p><p>{selected.email}</p></div><span className="sal-badge">未預約</span></div>
          <ContactHistory lead={selected} busy={busy} onContact={() => onContact(selected.id)} />
          <SourceBadge source={selected.source} />
          <form key={selected.id} onSubmit={save} className="sal-intake-form">
            <SourceField source={selected.source} disabled={busy} />
            <label>取得情境／需求備註<textarea name="note" rows={4} maxLength={3000} defaultValue={selected.note} disabled={busy} /></label>
            <button className="sal-secondary" disabled={busy}>儲存來源與備註</button>
          <div className="sal-intake-contact"><p className="sal-note">實際完成首次聯絡後再標記。此操作會移至「名單資訊」，不代表已分配或成交。</p>
            <button type="submit" value="contacted" className="sal-primary" disabled={busy}>已聯絡・移至名單資訊</button>
          </div>
          </form>
        </> : <div className="sal-empty">選擇左側新名單，檢視來源與備註。</div>}
      </section>
    </div>
  </>;
}
