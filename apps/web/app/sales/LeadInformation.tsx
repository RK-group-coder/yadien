import { SourceField } from './LeadSource';
import SearchSelect from '../components/SearchSelect';
import { statusName, type Lead } from './types';

export default function LeadInformation({ lead, busy, save }: { lead: Lead; busy: boolean; save: (input: unknown) => void }) {
  return <form className="sal-lead-information" onSubmit={e => {
    e.preventDefault();
    const input = Object.fromEntries(new FormData(e.currentTarget));
    if (!input.source) delete input.source;
    save(input);
  }}>
    <h3>基本資料</h3>
    <div className="sal-form-row">
      <label>姓名<input name="name" defaultValue={lead.name} required maxLength={80} disabled={busy} /></label>
      <label>電話<input name="phone" className="sal-phone-input" type="tel" defaultValue={lead.phone} required maxLength={30} disabled={busy} /></label>
    </div>
    <label>電子郵件<input name="email" type="email" defaultValue={lead.email ?? ''} maxLength={200} disabled={busy} /></label>
    <div className="sal-form-row"><SourceField source={lead.source} disabled={busy} />
      <label>名單狀態<SearchSelect name="status" defaultValue={lead.status} disabled={busy}>
        {Object.entries(statusName).filter(([key]) => key !== 'CONVERTED').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </SearchSelect></label>
    </div>
    <label>客戶需求／背景備註<textarea name="note" rows={4} maxLength={3000} defaultValue={lead.note} disabled={busy} /></label>
    <button className="sal-primary" disabled={busy}>儲存名單資訊</button>
    <p className="sal-note">此處維護基本資料。每次聯絡內容請至「名單聯絡」記錄，避免覆蓋歷次紀錄。</p>
  </form>;
}
