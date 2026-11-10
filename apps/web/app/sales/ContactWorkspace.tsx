"use client";
import { useState } from 'react';
import SearchSelect from '../components/SearchSelect';
import ContactHistory, { contactOutcomes, contactTime } from './ContactHistory';
import { SourceBadge } from './LeadSource';
import { lastContactAt } from './contactFilters';
import { statusName, type Lead } from './types';

export default function ContactWorkspace({ lead, busy, record, onInformation }: {
  lead: Lead; busy: boolean; record: (input: unknown) => Promise<boolean>; onInformation: () => void;
}) {
  const [note, setNote] = useState(''), [outcome, setOutcome] = useState('NOT_RECORDED');
  const last = lastContactAt(lead);
  const localDateValue = lead.followUpAt ? new Date(new Date(lead.followUpAt).getTime() - new Date(lead.followUpAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  return <section className="sal-panel sal-contact-workspace">
    <header className="sal-contact-identity"><div><h2>{lead.name}</h2><p className="sal-phone">{lead.phone}</p><SourceBadge source={lead.source} /></div>
      <div><span className="sal-badge">{statusName[lead.status]}</span><button className="sal-text-button" onClick={onInformation} disabled={busy}>查看名單資訊 ↗</button></div>
    </header>
    <div className="sal-contact-context"><span>{last ? `最近聯絡 ${contactTime(last)}` : '尚無聯絡紀錄'}</span><span>累計 {lead.contacts?.length ?? 0} 次</span></div>
    {lead.note && <details className="sal-contact-background"><summary>客戶需求／背景</summary><p>{lead.note}</p></details>}
    <form className="sal-contact-composer" onSubmit={async e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      const ok = await record({ ...data, note, outcome, followUpAt: data.followUpAt ? new Date(String(data.followUpAt)).toISOString() : null });
      if (ok) { setNote(''); setOutcome('NOT_RECORDED'); }
    }}>
      <h3>本次聯絡</h3>
      <label>聯絡結果<SearchSelect value={outcome} onChange={e => setOutcome(e.target.value)} disabled={busy}>
        {Object.entries(contactOutcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SearchSelect></label>
      <label>本次聯絡內容<textarea value={note} onChange={e => setNote(e.target.value)} rows={4} maxLength={3000} placeholder="記錄客戶回覆、需求或下次要跟進的事項；每次分別保存。" disabled={busy} /></label>
      <div className="sal-form-row">
        <label>聯絡後的名單狀態<SearchSelect name="status" defaultValue={lead.status} disabled={busy}>
          {Object.entries(statusName).filter(([key]) => key !== 'CONVERTED').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </SearchSelect></label>
        <label>下次追蹤時間<input type="datetime-local" name="followUpAt" defaultValue={localDateValue} disabled={busy} /></label>
      </div>
      <button className="sal-primary sal-full" disabled={busy}>{busy ? '儲存中…' : '聯絡・儲存本次紀錄'}</button>
      <p className="sal-note">儲存時自動記錄日期、時間及操作人員；不自動撥號，也不推定已接通。儲存後可能移出目前的未聯繫篩選。</p>
    </form>
    <ContactHistory lead={lead} busy={busy} showAction={false} />
  </section>;
}
