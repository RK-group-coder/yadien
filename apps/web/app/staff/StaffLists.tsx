'use client';

import { useEffect, useState } from 'react';
import { errorMessage } from '../member/errors';
import { addDaysTo, fmtShort, fmtYmd, localDateOf, localTimeOf, maskPhone, weekdayLabel } from '../member/format';
import { IconSearch } from '../member/icons';
import type { BookingList, BookingListRow, CourseType, MemberDetail, MemberFilter, MemberList, StaffApi } from './staffApi';
import { ProxyGroupSheet, ProxyPrivateSheet } from './StaffProxy';
import { Sheet, type PickedMember } from './StaffShared';
import { METHOD_LABEL } from './StaffPos';
import { IconPlus } from '../member/icons';

interface Props { api: StaffApi; tz: string; today: string; flash: (msg: string, error?: boolean) => void; onSell?: (m: PickedMember) => void }

// ================= 預約列表 =================

const RANGES = [
  { key: 'today', label: '今天' },
  { key: 'tomorrow', label: '明天' },
  { key: 'week', label: '未來 7 天' },
  { key: 'past7', label: '過去 7 天' },
] as const;

function statusOf(r: BookingListRow): { label: string; tone: string } {
  if (r.status === 'CANCELLED') return { label: r.cancelReason === 'SESSION_CANCELLED' ? '停課取消' : '會員取消', tone: 'off' };
  if (r.status === 'REDEEMED') return { label: '已到課', tone: 'live' };
  if (r.noShow) return { label: '未到課', tone: 'soon' };
  return { label: '預約成功', tone: 'later' };
}

export function StaffBookings({ api, tz, today, flash }: Props) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [by, setBy] = useState<'start' | 'created'>('start');
  const [type, setType] = useState<CourseType | 'ALL'>('ALL');
  const [status, setStatus] = useState<'all' | 'active' | 'cancelled' | 'attended' | 'noShow'>('all');
  const [q, setQ] = useState('');
  const [data, setData] = useState<BookingList | null>(null);
  const [proxy, setProxy] = useState<'group' | 'private' | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setData(null);
    api.bookingList({ from, to, by, type: type === 'ALL' ? undefined : type }).then(setData, (e) => flash(errorMessage(e), true));
  }, [api, from, to, by, type, flash, tick]);

  function preset(k: (typeof RANGES)[number]['key']) {
    const r = { today: [today, today], tomorrow: [addDaysTo(today, 1), addDaysTo(today, 1)], week: [today, addDaysTo(today, 6)], past7: [addDaysTo(today, -6), today] }[k];
    setFrom(r[0]);
    setTo(r[1]);
  }
  const term = q.trim().toLowerCase();
  const rows = (data?.rows ?? []).filter((r) => {
    if (status === 'active' && r.status === 'CANCELLED') return false;
    if (status === 'cancelled' && r.status !== 'CANCELLED') return false;
    if (status === 'attended' && r.status !== 'REDEEMED') return false;
    if (status === 'noShow' && !r.noShow) return false;
    return !term || r.member.name.toLowerCase().includes(term) || r.member.phone.includes(term) || r.session.course.toLowerCase().includes(term) || r.session.coach.toLowerCase().includes(term);
  });
  const stats = data?.stats;
  const cards = [
    { k: 'all', label: '總預約人數', v: stats?.total },
    { k: 'active', label: '有效預約', v: stats?.active },
    { k: 'cancelled', label: '取消預約', v: stats?.cancelled },
    { k: 'attended', label: '已到課', v: stats?.attended },
    { k: 'noShow', label: '未到課', v: stats?.noShow },
  ] as const;

  return (
    <div className="staff-board lst">
      <div className="ins-head">
        <div className="ins-seg crs-mini" role="group" aria-label="查詢依據">
          {([['start', '依開課時間'], ['created', '依預約時間']] as const).map(([k, l]) => (
            <button key={k} aria-pressed={by === k} className={`press${by === k ? ' on' : ''}`} onClick={() => setBy(k)}>{l}</button>
          ))}
        </div>
        <div className="lst-dates">
          <input type="date" value={from} onChange={(e) => e.target.value && (setFrom(e.target.value), e.target.value > to && setTo(e.target.value))} aria-label="開始日期" />
          <span className="muted">至</span>
          <input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="結束日期" />
        </div>
        <div className="crs-chips">
          {RANGES.map((r) => <button key={r.key} className="press" onClick={() => preset(r.key)}>{r.label}</button>)}
        </div>
        <div className="ins-seg crs-mini" role="group" aria-label="課程形式">
          {([['ALL', '全部'], ['GROUP', '團體課'], ['PRIVATE', '私人課']] as const).map(([k, l]) => (
            <button key={k} aria-pressed={type === k} className={`press${type === k ? ' on' : ''}`} onClick={() => setType(k)}>{l}</button>
          ))}
        </div>
        <span style={{ flex: 1 }} />
        <button className="press staff-action strong crs-add" onClick={() => setProxy('group')}><IconPlus size={16} /> 代約團課</button>
        <button className="press staff-action crs-add" onClick={() => setProxy('private')}><IconPlus size={16} /> 約私課</button>
      </div>
      {proxy === 'group' && <ProxyGroupSheet api={api} tz={tz} today={today} flash={flash} onClose={() => setProxy(null)} onDone={() => { setProxy(null); setTick((n) => n + 1); }} />}
      {proxy === 'private' && <ProxyPrivateSheet api={api} tz={tz} today={today} flash={flash} onClose={() => setProxy(null)} onDone={() => { setProxy(null); setTick((n) => n + 1); }} />}

      <div className="lst-stats">
        {cards.map((c) => (
          <button key={c.k} className={`press lst-stat${status === c.k ? ' on' : ''} k-${c.k}`} onClick={() => setStatus(c.k)}>
            <b className="serif">{c.v ?? '–'}</b>
            <span>{c.label}</span>
          </button>
        ))}
      </div>

      <section className="ins-card lst-card">
        <div className="ins-card-head">
          <span className="serif">{fmtYmd(from)}{to !== from ? ` – ${fmtYmd(to)}` : ''} 預約明細</span>
          <label className="staff-search lst-search ath-field-shell">
            <IconSearch size={18} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
            <span className="sr-only">搜尋</span>
            <input type="search" placeholder="會員、電話、課程或教練" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {!data ? <div className="skeleton" style={{ height: 240, borderRadius: 14 }} /> : rows.length === 0 ? (
          <p className="muted" style={{ margin: '18px 4px', fontSize: 14 }}>這段期間沒有符合的預約。</p>
        ) : (
          <div className="lst-table-wrap">
            <table className="lst-table">
              <thead>
                <tr><th>會員</th><th>課程</th><th>開課時間</th><th>預約時間</th><th>付款方式</th><th>狀態</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = statusOf(r);
                  const d = localDateOf(r.session.startAt, tz);
                  return (
                    <tr key={r.id} className={r.status === 'CANCELLED' ? 'off' : ''}>
                      <td><b>{r.member.name}</b><small className="muted">{maskPhone(r.member.phone)}</small></td>
                      <td>
                        <b>{r.session.course}</b>
                        <small className="muted">{r.session.courseType === 'GROUP' ? '團體課' : '私人課'} · {r.session.coach}</small>
                      </td>
                      <td>{fmtShort(d)} {weekdayLabel(d)}<small className="muted">{localTimeOf(r.session.startAt, tz)}</small></td>
                      <td>{fmtShort(localDateOf(r.createdAt, tz))}<small className="muted">{localTimeOf(r.createdAt, tz)}</small></td>
                      <td>{r.payment.source === 'WALLET' ? `${r.payment.name} 1 堂` : `${r.payment.name}`}<small className="muted">{r.payment.source === 'WALLET' ? '堂數／點數' : '月費方案額度'}</small></td>
                      <td><span className={`staff-chip tone-${st.tone}`}>{st.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.rows.length >= 1000 && <p className="muted" style={{ fontSize: 12 }}>只顯示前 1,000 筆，請縮小日期範圍。</p>}
      </section>
    </div>
  );
}

// ================= 會員清單 =================

const FILTERS: { key: MemberFilter; label: string }[] = [
  { key: 'all', label: '所有會員' },
  { key: 'active', label: '正常' },
  { key: 'plan', label: '有效方案' },
  { key: 'unpaid', label: '本月未繳費' },
  { key: 'suspended', label: '停權中' },
];

export function StaffMembers({ api, tz, today, flash, onSell }: Props) {
  const [filter, setFilter] = useState<MemberFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<MemberList | null>(null);

  useEffect(() => {
    const t = setTimeout(() => { setTerm(q.trim()); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    api.memberList({ q: term || undefined, filter, page }).then(setData, (e) => flash(errorMessage(e), true));
  }, [api, term, filter, page, flash, tick]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const date = (iso: string) => fmtYmd(localDateOf(iso, tz));

  return (
    <div className="staff-board lst">
      <div className="lst-stats">
        {FILTERS.map((f) => (
          <button key={f.key} className={`press lst-stat${filter === f.key ? ' on' : ''} k-${f.key}`} onClick={() => { setFilter(f.key); setPage(1); }}>
            <b className="serif">{data?.counts[f.key]?.toLocaleString() ?? '–'}</b>
            <span>{f.label}</span>
          </button>
        ))}
      </div>
      <section className="ins-card lst-card">
        <div className="ins-card-head">
          <span className="serif">會員清單</span>
          <button className="press staff-action strong crs-add" onClick={() => setCreating(true)}><IconPlus size={16} /> 新增會員</button>
          <label className="staff-search lst-search ath-field-shell">
            <IconSearch size={18} style={{ color: 'var(--muted)', flex: '0 0 auto' }} />
            <span className="sr-only">搜尋會員</span>
            <input type="search" placeholder="搜尋會員姓名或手機" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {!data ? <div className="skeleton" style={{ height: 240, borderRadius: 14 }} /> : data.rows.length === 0 ? (
          <p className="muted" style={{ margin: '18px 4px', fontSize: 14 }}>沒有符合的會員。</p>
        ) : (
          <div className="lst-table-wrap">
            <table className="lst-table">
              <thead>
                <tr><th>會員帳號／姓名</th><th>月費方案</th><th>堂數／點數</th><th>最近預約</th><th>最近入館</th><th>狀態</th></tr>
              </thead>
              <tbody>
                {data.rows.map((m) => {
                  const unpaid = m.membership && (!m.membership.paidThrough || m.membership.paidThrough.slice(0, 10) < localDateOf(new Date(), tz));
                  return (
                    <tr key={m.id} className="lst-click" onClick={() => setOpenId(m.id)}>
                      <td><b>{m.name}</b><small className="muted">{m.phone}</small></td>
                      <td>
                        {m.membership ? (
                          <>
                            {m.membership.plan}
                            <small className={unpaid ? 'staff-warn' : 'muted'}>
                              {m.membership.billingMode === 'RECURRING' ? '自動扣款' : '每月繳費'}
                              {m.membership.paidThrough ? ` · 已繳至 ${fmtYmd(m.membership.paidThrough)}` : ' · 尚未繳費'}
                            </small>
                          </>
                        ) : <span className="muted">—</span>}
                      </td>
                      <td>
                        {m.wallets.length ? m.wallets.map((w, i) => (
                          <span key={i} className="lst-wallet">{w.name} <b>{w.balance}</b><small className="muted">到期 {date(w.expiresAt)}</small></span>
                        )) : <span className="muted">—</span>}
                      </td>
                      <td>{m.lastBooking ? <>{m.lastBooking.course}<small className="muted">{date(m.lastBooking.startAt)}</small></> : <span className="muted">—</span>}</td>
                      <td>{m.inside ? <span className="staff-chip tone-live">館內</span> : m.lastVisit ? date(m.lastVisit) : <span className="muted">—</span>}</td>
                      <td>{m.status === 'ACTIVE' ? <span className="staff-chip">正常</span> : <span className="staff-chip tone-soon">停權</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && pages > 1 && (
          <div className="lst-pager">
            <button className="press staff-action" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一頁</button>
            <span className="muted">第 {page} / {pages} 頁 · 共 {data.total.toLocaleString()} 位</span>
            <button className="press staff-action" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一頁</button>
          </div>
        )}
      </section>
      {creating && <NewMemberSheet api={api} flash={flash} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); setTick((n) => n + 1); setOpenId(id); }} />}
      {openId && <MemberDrawer api={api} tz={tz} today={today} flash={flash} memberId={openId} onSell={onSell} onClose={() => { setOpenId(null); setTick((n) => n + 1); }} />}
    </div>
  );
}

function NewMemberSheet({ api, flash, onClose, onDone }: { api: StaffApi; flash: Props['flash']; onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ name: '', phone: '', email: '', note: '' });
  const [busy, setBusy] = useState(false);
  const ok = f.name.trim() && /^09\d{8}$/.test(f.phone.replace(/[\s-]/g, ''));
  async function submit() {
    if (!ok || busy) return;
    setBusy(true);
    try {
      const m = await api.createMember({ name: f.name.trim(), phone: f.phone, email: f.email.trim() || null, note: f.note.trim() || null });
      flash(`已新增會員 ${m.name}`);
      onDone(m.id);
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="新增會員" onClose={() => !busy && onClose()}>
      <form className="crs-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label><span>姓名</span><input autoFocus maxLength={30} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label><span>手機（會員帳號）</span><input inputMode="tel" placeholder="0912345678" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label className="span2"><span>Email<em className="muted">選填</em></span><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label className="span2"><span>備註<em className="muted">選填，只有員工看得到</em></span><textarea rows={3} maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <p className="crs-summary span2">新增後可以直接幫會員儲值或購買月費方案。會員用這支手機登入 App。</p>
        <div className="crs-actions span2">
          <button type="button" className="press staff-action" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '新增中…' : '新增會員'}</button>
        </div>
      </form>
    </Sheet>
  );
}

const MS_STATUS: Record<MemberDetail['memberships'][number]['status'], string> = { ACTIVE: '有效', PAUSED: '請假中', CANCELLED: '已終止', EXPIRED: '已到期' };
const BK_STATUS: Record<string, string> = { BOOKED: '已預約', CANCELLED: '已取消', REDEEMED: '已到課' };

function MemberDrawer({ api, tz, today, flash, memberId, onSell, onClose }: Props & { memberId: string; onClose: () => void }) {
  const [d, setD] = useState<MemberDetail | null>(null);
  const [edit, setEdit] = useState<{ name: string; phone: string; email: string; note: string; status: 'ACTIVE' | 'SUSPENDED' } | null>(null);
  const [leave, setLeave] = useState<{ id: string; endDate: string; reason: string } | null>(null);
  const [proxy, setProxy] = useState<'group' | 'private' | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.memberDetail(memberId).then(setD, (e) => flash(errorMessage(e), true));
  useEffect(() => void load(), [memberId]); // eslint-disable-line react-hooks/exhaustive-deps

  const date = (iso: string | null) => (iso ? fmtYmd(iso.length === 10 || iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : localDateOf(iso, tz)) : '—');
  async function run(fn: () => Promise<unknown>, ok: string) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      flash(ok);
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  const picked = d ? { id: d.id, name: d.name, phone: d.phone } : null;

  return (
    <>
    <Sheet title={d ? d.name : '會員資料'} onClose={() => !busy && !proxy && onClose()} side>
      {!d ? <div className="skeleton" style={{ height: 300, borderRadius: 14 }} /> : (
        <div className="mbr">
          <div className="mbr-head">
            <span className="muted">{d.phone}{d.email ? ` · ${d.email}` : ''} · 入會 {date(d.createdAt)} · 入館 {d.visitCount} 次</span>
            {d.status === 'SUSPENDED' && <span className="staff-chip tone-soon">停權中</span>}
            <span style={{ flex: 1 }} />
            {onSell && <button className="press staff-action strong" onClick={() => { onSell(picked!); onClose(); }}>儲值／購買方案</button>}
            <button className="press staff-action" onClick={() => setProxy('group')}>代約團課</button>
            <button className="press staff-action" onClick={() => setProxy('private')}>約私課</button>
            <button className="press staff-action" onClick={() => setEdit({ name: d.name, phone: d.phone, email: d.email ?? '', note: d.note ?? '', status: d.status })}>編輯資料</button>
          </div>
          {d.note && <p className="crs-summary">備註：{d.note}</p>}

          {edit && (
            <form className="crs-form mbr-edit" onSubmit={(e) => { e.preventDefault(); void run(() => api.updateMember(d.id, { ...edit, email: edit.email.trim() || null, note: edit.note.trim() || null }), '已更新會員資料').then(() => setEdit(null)); }}>
              <label><span>姓名</span><input maxLength={30} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
              <label><span>手機</span><input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
              <label><span>Email</span><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
              <div className="crs-field">
                <span>帳號狀態</span>
                <div className="crs-chips">
                  {([['ACTIVE', '正常'], ['SUSPENDED', '停權']] as const).map(([k, l]) => (
                    <button type="button" key={k} className={`press${edit.status === k ? ' on' : ''}`} onClick={() => setEdit({ ...edit, status: k })}>{l}</button>
                  ))}
                </div>
              </div>
              <label className="span2"><span>備註</span><textarea rows={2} maxLength={500} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
              <div className="crs-actions span2">
                <button type="button" className="press staff-action" onClick={() => setEdit(null)}>取消</button>
                <button type="submit" className="press staff-action strong" disabled={busy || !edit.name.trim()}>儲存</button>
              </div>
            </form>
          )}

          <h3 className="mbr-h">月費方案</h3>
          {d.memberships.length === 0 && <p className="muted mbr-empty">沒有月費方案。</p>}
          {d.memberships.map((m) => {
            const open = m.leaves.find((l) => !l.endedAt);
            return (
              <div key={m.id} className="mbr-card">
                <div className="mbr-row">
                  <b>{m.passPlan.name}</b>
                  <span className={`staff-chip${m.status === 'PAUSED' ? ' tone-soon' : m.status === 'ACTIVE' ? '' : ' tone-off'}`}>{MS_STATUS[m.status]}</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    合約 {date(m.contractStart)} – {m.contractEnd ? date(m.contractEnd) : '無綁約'} · {m.billingMode === 'RECURRING' ? '自動扣款' : '每月繳費'} · 已繳至 {date(m.paidThrough)}
                  </span>
                  <span style={{ flex: 1 }} />
                  {m.status === 'ACTIVE' && <button className="press staff-action" onClick={() => setLeave({ id: m.id, endDate: addDaysTo(today, 13), reason: '' })}>請假</button>}
                  {m.status === 'PAUSED' && open && <button className="press staff-action strong" disabled={busy} onClick={() => void run(() => api.endLeave(m.id), '已銷假，合約到期日已依請假天數順延')}>銷假</button>}
                </div>
                {open && <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>請假中：{date(open.startDate)} 起，預計到 {date(open.endDate)}{open.reason ? ` · ${open.reason}` : ''}。請假期間無法用此方案預約。</p>}
                {leave?.id === m.id && (
                  <form className="mbr-leave" onSubmit={(e) => { e.preventDefault(); void run(() => api.startLeave(m.id, leave.endDate, leave.reason.trim() || undefined), '已開始請假').then(() => setLeave(null)); }}>
                    <label><span>今天起請假到</span><input type="date" min={today} value={leave.endDate} onChange={(e) => e.target.value && setLeave({ ...leave, endDate: e.target.value })} /></label>
                    <label style={{ flex: 1 }}><span>原因</span><input maxLength={100} placeholder="例：出國、受傷" value={leave.reason} onChange={(e) => setLeave({ ...leave, reason: e.target.value })} /></label>
                    <button type="button" className="press staff-action" onClick={() => setLeave(null)}>取消</button>
                    <button type="submit" className="press staff-action strong" disabled={busy}>確定請假</button>
                  </form>
                )}
                {m.leaves.filter((l) => l.endedAt).length > 0 && (
                  <details className="staff-cancelled"><summary>請假紀錄 {m.leaves.filter((l) => l.endedAt).length} 筆</summary>
                    <ul>{m.leaves.filter((l) => l.endedAt).map((l) => <li key={l.id}>{date(l.startDate)} 起 {l.days} 天{l.reason ? ` · ${l.reason}` : ''}</li>)}</ul>
                  </details>
                )}
              </div>
            );
          })}

          <h3 className="mbr-h">堂數／點數</h3>
          {d.wallets.length === 0 && <p className="muted mbr-empty">沒有儲值紀錄。</p>}
          <div className="mbr-wallets">
            {d.wallets.map((w) => (
              <div key={w.id} className={`mbr-wallet${w.usable ? '' : ' off'}`}>
                <span className="muted" style={{ fontSize: 12 }}>{w.ticketPlan?.name ?? w.ticketType.name}</span>
                <b className="serif">{w.balance}<small> 剩餘</small></b>
                <span className="muted" style={{ fontSize: 12 }}>{w.usable ? `到期 ${date(w.expiresAt)}` : w.balance === 0 ? '已用完' : '已過期'}</span>
              </div>
            ))}
          </div>

          <div className="mbr-cols">
            <div>
              <h3 className="mbr-h">最近預約</h3>
              {d.bookings.length === 0 && <p className="muted mbr-empty">沒有預約紀錄。</p>}
              <ul className="mbr-list">
                {d.bookings.map((b) => <li key={b.id}><span>{date(b.session.startAt)} {localTimeOf(b.session.startAt, tz)} {b.session.course.name}</span><span className="muted">{BK_STATUS[b.status]}</span></li>)}
              </ul>
            </div>
            <div>
              <h3 className="mbr-h">消費紀錄</h3>
              {d.sales.length === 0 && <p className="muted mbr-empty">沒有消費紀錄。</p>}
              <ul className="mbr-list">
                {d.sales.map((s) => <li key={s.id}><span>{date(s.createdAt)} {s.items.map((i) => i.name).join('、')}</span><span className="muted">{METHOD_LABEL[s.paymentMethod]} NT$ {Number(s.total).toLocaleString()}</span></li>)}
              </ul>
            </div>
          </div>
        </div>
      )}
    </Sheet>
    {/* outside the member sheet: a nested fixed overlay would be clipped by the sheet's transform */}
    {proxy === 'group' && picked && <ProxyGroupSheet api={api} tz={tz} today={today} flash={flash} member={picked} onClose={() => setProxy(null)} onDone={() => { setProxy(null); void load(); }} />}
    {proxy === 'private' && picked && <ProxyPrivateSheet api={api} tz={tz} today={today} flash={flash} member={picked} onClose={() => setProxy(null)} onDone={() => { setProxy(null); void load(); }} />}
    </>
  );
}
