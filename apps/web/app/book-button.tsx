'use client';

import { useRef, useState } from 'react';
import { API_URL, headers, SessionRow } from './api';

interface Props {
  tenantId: string;
  memberId: string;
  session: SessionRow;
  alreadyBooked: boolean;
  membershipId?: string;
  walletId?: string;
}

/**
 * One idempotency key per "intent to book this session": double clicks and network
 * retries reuse it, so the server charges at most once.
 */
export function BookButton({ tenantId, memberId, session, alreadyBooked, membershipId, walletId }: Props) {
  const key = useRef<string>(crypto.randomUUID());
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>(alreadyBooked ? 'done' : 'idle');
  const [msg, setMsg] = useState('');

  const source = membershipId
    ? { paymentSource: 'MEMBERSHIP', membershipId }
    : walletId
      ? { paymentSource: 'WALLET', walletId }
      : null;

  async function onBook() {
    if (!source) return;
    setState('busy');
    try {
      const res = await fetch(`${API_URL}/bookings`, {
        method: 'POST',
        headers: { ...headers(tenantId, memberId), 'Content-Type': 'application/json', 'Idempotency-Key': key.current },
        body: JSON.stringify({ sessionId: session.id, ...source }),
      });
      const body = await res.json();
      if (res.ok) {
        setState('done');
      } else {
        setState('error');
        setMsg(body.code ?? String(res.status));
        key.current = crypto.randomUUID(); // a failed attempt may be retried as a new intent
      }
    } catch {
      setState('error');
      setMsg('網路錯誤，請再試一次'); // keep the same key: the request may have gone through
    }
  }

  if (state === 'done') return <span style={{ color: '#0a7d32', fontWeight: 600 }}>已預約</span>;
  if (!session.bookingOpen) return <span style={{ color: '#888' }}>尚未開放</span>;
  if (session.seatsLeft <= 0) return <span style={{ color: '#888' }}>額滿</span>;
  return (
    <div style={{ textAlign: 'right' }}>
      <button
        onClick={onBook}
        disabled={state === 'busy' || !source}
        style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1f4fd1', color: '#fff', cursor: 'pointer' }}
      >
        {state === 'busy' ? '預約中…' : '預約'}
      </button>
      {state === 'error' && <div style={{ color: '#b00020', fontSize: 12 }}>{msg}</div>}
    </div>
  );
}
