import type { Lead } from './types';
export const contactOutcomes: Record<string, string> = { NOT_RECORDED: '未註記結果', NO_ANSWER: '未接通', CONNECTED: '已接通', CALL_BACK: '待回電' };

export const contactTime = (at: string) => new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(new Date(at));

export default function ContactHistory({ lead, busy, onContact, showAction = true }: { lead: Lead; busy: boolean; onContact?: () => void; showAction?: boolean }) {
  return <section className="sal-contact-history" aria-label="聯絡紀錄">
    {showAction && onContact && ['UNBOOKED', 'FOLLOWING'].includes(lead.status) && <div className="sal-contact-action">
      <button type="button" className="sal-primary" disabled={busy} onClick={onContact}>聯絡</button>
      <small>點擊即記錄時間，不代表已接通或已預約。</small>
    </div>}
    {!!lead.contacts?.length && <details key={lead.id}>
      <summary>聯絡紀錄（{lead.contacts.length}）</summary>
      <ol>{lead.contacts.map(record => <li key={record.id}><time dateTime={record.contactedAt}>{contactTime(record.contactedAt)}</time><span>{record.staffName} · {contactOutcomes[record.outcome ?? 'NOT_RECORDED']}</span>{record.note && <p className="sal-contact-note">{record.note}</p>}</li>)}</ol>
    </details>}
  </section>;
}
