import { API_URL, headers, Me, SessionRow } from './api';
import { BookButton } from './book-button';

type Search = Promise<{ tenant?: string; branch?: string; member?: string }>;

const fmt = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Member-facing: upcoming sessions of one branch, with a book button. */
export default async function Page({ searchParams }: { searchParams: Search }) {
  const { tenant, branch, member } = await searchParams;
  if (!tenant || !branch) {
    return (
      <main>
        <h1>課表</h1>
        <p>請以 <code>?tenant=…&amp;branch=…&amp;member=…</code> 開啟（seed 執行後會印出範例網址）。</p>
      </main>
    );
  }

  const [sessionsRes, meRes] = await Promise.all([
    fetch(`${API_URL}/branches/${branch}/sessions`, { headers: headers(tenant), cache: 'no-store' }),
    member ? fetch(`${API_URL}/me`, { headers: headers(tenant, member), cache: 'no-store' }) : null,
  ]);
  if (!sessionsRes.ok) return <main><h1>課表</h1><p>無法載入課表（{sessionsRes.status}）</p></main>;
  const sessions = (await sessionsRes.json()) as SessionRow[];
  const me = meRes && meRes.ok ? ((await meRes.json()) as Me) : null;
  const booked = new Set(me?.bookings.map((b) => b.sessionId));

  return (
    <main>
      <h1 style={{ fontSize: 22 }}>近期課程</h1>
      {me?.member && (
        <p style={{ color: '#555' }}>
          {me.member.name}・
          {me.memberships.map((m) => m.passPlan.name).join('、') || '無月費方案'}・
          {me.wallets.map((w) => `${w.ticketType.name} ${w.balance} 點`).join('、') || '無點數'}
        </p>
      )}
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {sessions.map((s) => (
          <li key={s.id} style={{ background: '#fff', border: '1px solid #e5e5e5', borderRadius: 8, padding: 12, marginBottom: 8, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 600 }}>{fmt.format(new Date(s.startAt))}・{s.course}</div>
              <div style={{ color: '#555', fontSize: 14 }}>
                {s.category.name}・{s.coach.name}・{s.room.name}{s.room.tier === 'VIP' ? '（VIP）' : ''}・{s.minutes} 分鐘
              </div>
              <div style={{ fontSize: 14 }}>剩餘 {s.seatsLeft} / {s.capacity}</div>
            </div>
            {member && me ? (
              <BookButton
                tenantId={tenant}
                memberId={member}
                session={s}
                alreadyBooked={booked.has(s.id)}
                membershipId={me.memberships[0]?.id}
                walletId={me.wallets[0]?.id}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {sessions.length === 0 && <p>目前沒有開放的課程。</p>}
    </main>
  );
}
