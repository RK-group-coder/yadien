'use client';

import { useEffect, useState } from 'react';
import { errorMessage } from '../member/errors';
import { maskPhone } from '../member/format';
import { IconSearch } from '../member/icons';
import type { MemberListRow, StaffApi } from './staffApi';

export interface PickedMember { id: string; name: string; phone: string }

/** Search members by name / phone and pick one (POS, 代約). */
export function MemberPicker({ api, value, onChange, flash, placeholder = '搜尋會員姓名或手機' }: {
  api: StaffApi; value: PickedMember | null; onChange: (m: PickedMember | null) => void; flash: (m: string, e?: boolean) => void; placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<MemberListRow[] | null>(null);
  useEffect(() => {
    const term = q.trim();
    if (!term) return setHits(null);
    const t = setTimeout(() => api.memberList({ q: term }).then((r) => setHits(r.rows.slice(0, 8)), (e) => flash(errorMessage(e), true)), 250);
    return () => clearTimeout(t);
  }, [q, api, flash]);

  if (value) {
    return (
      <div className="pick-chosen">
        <span className="staff-member-initial serif" aria-hidden="true">{value.name.charAt(0)}</span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <b>{value.name}</b>
          <span className="muted" style={{ fontSize: 12 }}>{maskPhone(value.phone)}</span>
        </span>
        <button type="button" className="press staff-action" onClick={() => onChange(null)}>更換</button>
      </div>
    );
  }
  return (
    <div className="pick">
      <label className="staff-search ath-field-shell" style={{ flex: 'none' }}>
        <IconSearch size={18} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
        <span className="sr-only">{placeholder}</span>
        <input type="search" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {hits && (
        <ul className="pick-hits">
          {hits.length === 0 && <li className="muted" style={{ padding: 10, fontSize: 13 }}>找不到符合的會員</li>}
          {hits.map((m) => (
            <li key={m.id}>
              <button type="button" className="press" onClick={() => { onChange({ id: m.id, name: m.name, phone: m.phone }); setQ(''); }}>
                <b>{m.name}</b>
                <span className="muted">{maskPhone(m.phone)}</span>
                <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
                  {m.status !== 'ACTIVE' ? '停權' : m.membership?.plan ?? (m.wallets[0] ? `${m.wallets[0].name} ${m.wallets[0].balance}` : '無方案')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Sheet({ title, onClose, children, wide, side }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; side?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={`sheet-bg staff-stop-sheet crs-sheet-bg${side ? ' side' : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet crs-sheet${side ? ' side' : ''}`} style={wide && !side ? { width: 'min(760px, calc(100% - 32px))' } : undefined} role="dialog" aria-modal="true" aria-label={title}>
        <span className="serif" style={{ fontSize: 22, fontWeight: 700 }}>{title}</span>
        {children}
      </div>
    </div>
  );
}

export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** The instant of local `ymd` + `hhmm` in `tz` (ISO string). */
export function zonedIso(ymd: string, hhmm: string, tz: string): string {
  const guess = new Date(`${ymd}T${hhmm}:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(guess).map((x) => [x.type, x.value]));
  const asLocal = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess.getTime() - (asLocal - guess.getTime())).toISOString();
}

/** Two-state switch (role=switch). */
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`press set-switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}
