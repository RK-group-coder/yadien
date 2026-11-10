'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../member/errors';
import { addDaysTo, fmtShort, fmtYmd, localDateOf, localTimeOf, money, weekdayLabel } from '../member/format';
import { IconPlus } from '../member/icons';
import { IconBell, IconImage, IconTicketCut } from './staffIcons';
import type { Audience, AudienceType, BannerInput, BannerRow, CouponInput, CouponRow, NotificationList, NotificationRow, ScheduleSession, StaffApi } from './staffApi';
import { MemberPicker, Sheet, Toggle, zonedIso, type PickedMember } from './StaffShared';

export type MarketingView = 'notifications' | 'banners' | 'coupons';
interface Props { api: StaffApi; tz: string; today: string; flash: (m: string, e?: boolean) => void; view: MarketingView; onViewChange: (v: MarketingView) => void }

/** 行銷與通知: 自訂通知（立即／排程、對象篩選）、App 輪播廣告、折扣碼與成效. */
export default function StaffMarketing({ api, tz, today, flash, view, onViewChange }: Props) {
  return (
    <div className="staff-board mk">
      <div className="ins-head">
        <div className="ins-seg" role="tablist" aria-label="行銷與通知">
          {([['notifications', '自訂通知'], ['banners', 'App 輪播廣告'], ['coupons', '折扣碼']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={`press${view === k ? ' on' : ''}`} onClick={() => onViewChange(k)}>{l}</button>
          ))}
        </div>
      </div>
      {view === 'notifications' && <Notifications api={api} tz={tz} today={today} flash={flash} />}
      {view === 'banners' && <Banners api={api} tz={tz} flash={flash} />}
      {view === 'coupons' && <Coupons api={api} tz={tz} flash={flash} />}
    </div>
  );
}

const when = (iso: string, tz: string) => { const d = localDateOf(iso, tz); return `${fmtShort(d)} ${weekdayLabel(d)} ${localTimeOf(iso, tz)}`; };

// ================= 自訂通知 =================

const AUDIENCES: { key: AudienceType; label: string; hint: string }[] = [
  { key: 'ALL', label: '全部會員', hint: '所有正常狀態的會員' },
  { key: 'ACTIVE_PLAN', label: '有效方案會員', hint: '目前持有有效月費方案' },
  { key: 'PLAN', label: '指定方案', hint: '持有所選方案的會員' },
  { key: 'SESSION', label: '指定課程學員', hint: '預約了所選課堂的會員' },
  { key: 'MEMBERS', label: '指定會員', hint: '逐一挑選' },
];

function audienceLabel(a: Audience): string {
  if (a.reminderFor) return '課堂學員（課前提醒）';
  const base = AUDIENCES.find((x) => x.key === a.type)?.label ?? a.type;
  return a.ids?.length ? `${base}（${a.ids.length}）` : base;
}

function Notifications({ api, tz, today, flash }: { api: StaffApi; tz: string; today: string; flash: Props['flash'] }) {
  const [data, setData] = useState<NotificationList | null>(null);
  const [filter, setFilter] = useState<'ALL' | 'SENT' | 'SCHEDULED' | 'SYSTEM'>('ALL');
  const [compose, setCompose] = useState(false);
  const load = useCallback(() => api.notifications().then(setData, (e) => flash(errorMessage(e), true)), [api, flash]);
  useEffect(() => void load(), [load]);

  async function cancel(n: NotificationRow) {
    if (!window.confirm(`取消排程通知「${n.title}」？`)) return;
    try {
      await api.cancelNotification(n.id);
      flash('已取消排程');
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }

  const rows = (data?.notifications ?? []).filter((n) =>
    filter === 'ALL' ? true : filter === 'SYSTEM' ? n.system : filter === 'SENT' ? n.status === 'SENT' && !n.system : n.status === 'SCHEDULED');
  const sentManual = data?.notifications.filter((n) => n.status === 'SENT' && !n.system) ?? [];
  const reach = sentManual.reduce((s, n) => s + n.recipientCount, 0);
  const reads = sentManual.reduce((s, n) => s + n.readCount, 0);
  const cards = [
    { k: 'ALL', label: '全部通知', v: data?.notifications.length },
    { k: 'SENT', label: '已發送', v: sentManual.length },
    { k: 'SCHEDULED', label: '排程中', v: data?.counts.SCHEDULED },
    { k: 'SYSTEM', label: '系統自動通知', v: data?.notifications.filter((n) => n.system).length },
  ] as const;

  return (
    <>
      <div className="lst-stats mk-stats">
        {cards.map((c) => (
          <button key={c.k} className={`press lst-stat${filter === c.k ? ' on' : ''}`} onClick={() => setFilter(c.k)}>
            <b className="serif">{c.v ?? '–'}</b>
            <span>{c.label}</span>
          </button>
        ))}
        <div className="lst-stat mk-rate">
          <b className="serif">{reach ? `${Math.round((reads / reach) * 100)}%` : '–'}</b>
          <span>平均開啟率</span>
        </div>
      </div>
      <section className="ins-card lst-card">
        <div className="ins-card-head">
          <span className="serif">通知紀錄</span>
          {data?.canEdit && <button className="press staff-action strong crs-add" onClick={() => setCompose(true)}><IconPlus size={16} /> 撰寫通知</button>}
        </div>
        {!data ? <div className="skeleton" style={{ height: 240, borderRadius: 14 }} /> : rows.length === 0 ? (
          <div className="empty" style={{ padding: '36px 10px' }}>
            <IconBell size={28} style={{ color: 'var(--muted)' }} />
            <span className="muted" style={{ fontSize: 14 }}>還沒有通知。發一則公告給會員吧！</span>
          </div>
        ) : (
          <ul className="mk-list">
            {rows.map((n) => {
              const rate = n.recipientCount ? Math.round((n.readCount / n.recipientCount) * 100) : 0;
              return (
                <li key={n.id} className={`mk-note${n.status === 'CANCELLED' ? ' off' : ''}`}>
                  <span className={`mk-note-icon${n.system ? ' sys' : ''}`} aria-hidden="true"><IconBell size={18} /></span>
                  <div className="mk-note-main">
                    <div className="mk-note-top">
                      <b>{n.title}</b>
                      {n.system && <span className="staff-chip">系統</span>}
                      {n.status === 'SCHEDULED' && <span className="staff-chip tone-later">排程 {when(n.sendAt, tz)}</span>}
                      {n.status === 'CANCELLED' && <span className="staff-chip tone-off">已取消</span>}
                    </div>
                    <p className="mk-note-body">{n.body}</p>
                    <div className="mk-note-meta muted">
                      <span>{audienceLabel(n.audience)}</span>
                      <span>{n.channels.map((c) => (c === 'APP' ? 'App 推播' : 'Email')).join('、')}</span>
                      <span>{n.status === 'SENT' && n.sentAt ? `發送於 ${when(n.sentAt, tz)}` : `建立於 ${when(n.createdAt, tz)}`}</span>
                    </div>
                  </div>
                  <div className="mk-note-side">
                    {n.status === 'SENT' ? (
                      <>
                        <span className="mk-reach"><b className="serif">{n.recipientCount}</b> 人收到</span>
                        <span className="mk-bar" aria-label={`開啟率 ${rate}%`}><i style={{ width: `${rate}%` }} /></span>
                        <span className="muted" style={{ fontSize: 12 }}>已讀 {n.readCount}（{rate}%）</span>
                      </>
                    ) : n.status === 'SCHEDULED' && data.canEdit ? (
                      <button className="press staff-action" onClick={() => void cancel(n)}>取消排程</button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {compose && <ComposeSheet api={api} tz={tz} today={today} flash={flash} onClose={() => setCompose(false)} onDone={() => { setCompose(false); void load(); }} />}
    </>
  );
}

function ComposeSheet({ api, tz, today, flash, onClose, onDone }: { api: StaffApi; tz: string; today: string; flash: Props['flash']; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [channels, setChannels] = useState<string[]>(['APP']);
  const [type, setType] = useState<AudienceType>('ALL');
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [members, setMembers] = useState<PickedMember[]>([]);
  const [plans, setPlans] = useState<{ id: string; name: string }[] | null>(null);
  const [sessions, setSessions] = useState<ScheduleSession[] | null>(null);
  const [schedule, setSchedule] = useState(false);
  const [date, setDate] = useState(addDaysTo(today, 1));
  const [time, setTime] = useState('09:00');
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (type === 'PLAN' && !plans) api.posCatalog().then((c) => setPlans(c.passPlans), (e) => flash(errorMessage(e), true));
    if (type === 'SESSION' && !sessions) api.schedule(today, 7).then((s) => setSessions(s.sessions.filter((x) => x.status === 'NORMAL' && x.bookedCount > 0)), (e) => flash(errorMessage(e), true));
  }, [type, plans, sessions, api, today, flash]);

  const ids = type === 'PLAN' ? planIds : type === 'SESSION' ? sessionIds : type === 'MEMBERS' ? members.map((m) => m.id) : [];
  const needsIds = type === 'PLAN' || type === 'SESSION' || type === 'MEMBERS';
  const audience: Audience = needsIds ? { type, ids } : { type };
  const audienceKey = JSON.stringify(audience);
  useEffect(() => {
    setCount(null);
    if (needsIds && !ids.length) return setCount(0);
    const t = setTimeout(() => api.previewAudience(JSON.parse(audienceKey)).then((r) => setCount(r.count), () => setCount(null)), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey, api]);

  const ok = title.trim() && body.trim() && channels.length && (!needsIds || ids.length) && !busy;
  async function send() {
    if (!ok) return;
    setBusy(true);
    try {
      const sendAt = schedule ? zonedIso(date, time, tz) : null;
      const r = await api.createNotification({ title: title.trim(), body: body.trim(), channels, audience, sendAt });
      flash(r.status === 'SENT' ? `已發送給 ${r.recipientCount} 位會員` : `已排程於 ${when(r.sendAt, tz)} 發送`);
      onDone();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <Sheet title="撰寫通知" onClose={onClose} wide>
      <div className="mk-compose">
        <form className="crs-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="span2">
            <span>標題<em className="muted">{title.length}/60</em></span>
            <input value={title} maxLength={60} placeholder="例：颱風停課公告" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="span2">
            <span>內容<em className="muted">{body.length}/2000</em></span>
            <textarea rows={4} value={body} maxLength={2000} placeholder="想告訴會員的事…" onChange={(e) => setBody(e.target.value)} />
          </label>
          <div className="crs-field span2">
            <span>發送管道</span>
            <div className="crs-chips">
              {([['APP', 'App 推播'], ['EMAIL', 'Email']] as const).map(([k, l]) => (
                <button type="button" key={k} className={`press${channels.includes(k) ? ' on' : ''}`} onClick={() => setChannels(toggle(channels, k))}>{channels.includes(k) ? '✓ ' : ''}{l}</button>
              ))}
            </div>
          </div>
          <div className="crs-field span2">
            <span>發送對象<em className="muted">{AUDIENCES.find((a) => a.key === type)?.hint}</em></span>
            <div className="crs-chips">
              {AUDIENCES.map((a) => <button type="button" key={a.key} className={`press${type === a.key ? ' on' : ''}`} onClick={() => setType(a.key)}>{a.label}</button>)}
            </div>
            {type === 'PLAN' && (
              <div className="crs-chips mk-sub">
                {!plans ? <span className="muted">載入中…</span> : plans.map((p) => (
                  <button type="button" key={p.id} className={`press${planIds.includes(p.id) ? ' on' : ''}`} onClick={() => setPlanIds(toggle(planIds, p.id))}>{planIds.includes(p.id) ? '✓ ' : ''}{p.name}</button>
                ))}
              </div>
            )}
            {type === 'SESSION' && (
              <div className="mk-sessions">
                {!sessions ? <span className="muted">載入中…</span> : sessions.length === 0 ? <span className="muted">未來 7 天沒有已有人預約的課。</span> : sessions.map((s) => {
                  const on = sessionIds.includes(s.id);
                  const d = localDateOf(s.startAt, tz);
                  return (
                    <button type="button" key={s.id} className={`press mk-session${on ? ' on' : ''}`} onClick={() => setSessionIds(toggle(sessionIds, s.id))}>
                      <b>{s.course.name}</b>
                      <span className="muted">{fmtShort(d)} {weekdayLabel(d)} {localTimeOf(s.startAt, tz)} · {s.coach.name} · {s.bookedCount} 人</span>
                    </button>
                  );
                })}
              </div>
            )}
            {type === 'MEMBERS' && (
              <div className="mk-sub" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <MemberPicker api={api} value={null} flash={flash} onChange={(m) => m && !members.some((x) => x.id === m.id) && setMembers([...members, m])} placeholder="搜尋並加入會員" />
                <div className="crs-chips">
                  {members.map((m) => <button type="button" key={m.id} className="press on" onClick={() => setMembers(members.filter((x) => x.id !== m.id))}>{m.name} ✕</button>)}
                </div>
              </div>
            )}
          </div>
          <div className="crs-field span2">
            <span>發送時間</span>
            <div className="crs-chips">
              <button type="button" className={`press${!schedule ? ' on' : ''}`} onClick={() => setSchedule(false)}>立即發送</button>
              <button type="button" className={`press${schedule ? ' on' : ''}`} onClick={() => setSchedule(true)}>排程發送</button>
            </div>
            {schedule && (
              <div className="lst-dates mk-sub">
                <input type="date" value={date} min={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="發送日期" />
                <input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label="發送時間" />
              </div>
            )}
          </div>
          <div className="crs-actions span2">
            <span className="muted mk-count">預計送達 <b className="serif">{count ?? '…'}</b> 位會員</span>
            <button type="button" className="press staff-action" onClick={onClose} disabled={busy}>取消</button>
            <button type="submit" className="press staff-action strong" disabled={!ok}>{busy ? '處理中…' : schedule ? '排程發送' : '立即發送'}</button>
          </div>
        </form>
        <aside className="mk-phone" aria-label="App 預覽">
          <div className="mk-phone-screen">
            <span className="mk-phone-time">9:41</span>
            <div className="mk-push">
              <span className="mk-push-app"><img src="/brand/athens-mark.png" alt="" /> 雅典健身 · 現在</span>
              <b>{title || '通知標題'}</b>
              <span>{body || '通知內容會顯示在這裡。'}</span>
            </div>
          </div>
        </aside>
      </div>
    </Sheet>
  );
}

// ================= App 輪播廣告 =================

function bannerState(b: BannerRow): { label: string; tone: string } {
  const now = Date.now();
  if (!b.active) return { label: '已下架', tone: 'off' };
  if (b.endsAt && Date.parse(b.endsAt) <= now) return { label: '已結束', tone: 'off' };
  if (b.startsAt && Date.parse(b.startsAt) > now) return { label: '排程中', tone: 'later' };
  return { label: '上架中', tone: 'live' };
}

function Banners({ api, tz, flash }: { api: StaffApi; tz: string; flash: Props['flash'] }) {
  const [data, setData] = useState<{ canEdit: boolean; banners: BannerRow[] } | null>(null);
  const [edit, setEdit] = useState<BannerRow | 'new' | null>(null);
  const [slide, setSlide] = useState(0);
  const load = useCallback(() => api.banners().then(setData, (e) => flash(errorMessage(e), true)), [api, flash]);
  useEffect(() => void load(), [load]);
  const live = (data?.banners ?? []).filter((b) => bannerState(b).label === '上架中').sort((a, b) => a.sortOrder - b.sortOrder);
  useEffect(() => {
    if (live.length < 2) return;
    const t = setInterval(() => setSlide((n) => (n + 1) % live.length), 3500);
    return () => clearInterval(t);
  }, [live.length]);

  async function toggle(b: BannerRow) {
    try {
      await api.updateBanner(b.id, { active: !b.active });
      flash(b.active ? `已下架「${b.title}」` : `已上架「${b.title}」`);
      await load();
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }
  const range = (b: BannerRow) => (b.startsAt || b.endsAt ? `${b.startsAt ? fmtYmd(localDateOf(b.startsAt, tz)) : '即日起'} – ${b.endsAt ? fmtYmd(localDateOf(b.endsAt, tz)) : '不限'}` : '不限期間');

  return (
    <div className="mk-banners">
      <section className="ins-card lst-card">
        <div className="ins-card-head">
          <span className="serif">輪播廣告</span>
          <span className="muted" style={{ fontSize: 13 }}>App 首頁依排序輪播「上架中」的廣告</span>
          {data?.canEdit && <button className="press staff-action strong crs-add" onClick={() => setEdit('new')}><IconPlus size={16} /> 新增廣告</button>}
        </div>
        {!data ? <div className="skeleton" style={{ height: 240, borderRadius: 14 }} /> : data.banners.length === 0 ? (
          <div className="empty" style={{ padding: '36px 10px' }}><IconImage size={28} style={{ color: 'var(--muted)' }} /><span className="muted">還沒有輪播廣告。</span></div>
        ) : (
          <div className="mk-banner-grid">
            {data.banners.map((b) => {
              const st = bannerState(b);
              return (
                <article key={b.id} className={`mk-banner${st.tone === 'off' ? ' off' : ''}`}>
                  <div className="mk-banner-img" style={b.imageUrl ? { backgroundImage: `url(${b.imageUrl})` } : undefined}>
                    <span className={`staff-chip tone-${st.tone}`}>{st.label}</span>
                    <div className="mk-banner-cap"><b>{b.title}</b>{b.subtitle && <span>{b.subtitle}</span>}</div>
                  </div>
                  <div className="mk-banner-foot">
                    <span className="muted">{range(b)} · 排序 {b.sortOrder}</span>
                    {data.canEdit && (
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <Toggle on={b.active} label={`上架「${b.title}」`} onChange={() => void toggle(b)} />
                        <button className="press staff-action" onClick={() => setEdit(b)}>編輯</button>
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      <aside className="mk-phone" aria-label="App 首頁預覽">
        <div className="mk-phone-screen light">
          <span className="mk-phone-time">9:41</span>
          <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>早安，陳小美</span>
          {live.length ? (
            <div className="mk-carousel">
              {live.map((b, i) => (
                <div key={b.id} className={`mk-slide${i === slide % live.length ? ' on' : ''}`} style={b.imageUrl ? { backgroundImage: `url(${b.imageUrl})` } : undefined}>
                  <div className="mk-banner-cap"><b>{b.title}</b>{b.subtitle && <span>{b.subtitle}</span>}</div>
                </div>
              ))}
              <div className="mk-dots">{live.map((b, i) => <i key={b.id} className={i === slide % live.length ? 'on' : ''} />)}</div>
            </div>
          ) : <div className="mk-carousel empty-c muted">沒有上架中的廣告</div>}
          <div className="mk-phone-row" /><div className="mk-phone-row short" />
        </div>
        <span className="muted" style={{ fontSize: 12, textAlign: 'center' }}>會員 App 首頁預覽</span>
      </aside>
      {edit && <BannerSheet api={api} tz={tz} flash={flash} banner={edit === 'new' ? null : edit} nextOrder={data?.banners.length ?? 0} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void load(); }} />}
    </div>
  );
}

function BannerSheet({ api, tz, flash, banner, nextOrder, onClose, onDone }: { api: StaffApi; tz: string; flash: Props['flash']; banner: BannerRow | null; nextOrder: number; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    title: banner?.title ?? '', subtitle: banner?.subtitle ?? '', imageUrl: banner?.imageUrl ?? '', linkUrl: banner?.linkUrl ?? '',
    start: banner?.startsAt ? localDateOf(banner.startsAt, tz) : '', end: banner?.endsAt ? localDateOf(banner.endsAt, tz) : '', sortOrder: banner?.sortOrder ?? nextOrder,
  });
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!f.title.trim() || busy) return;
    setBusy(true);
    const body: BannerInput = {
      title: f.title.trim(), subtitle: f.subtitle.trim() || null, imageUrl: f.imageUrl.trim() || null, linkUrl: f.linkUrl.trim() || null,
      startsAt: f.start ? zonedIso(f.start, '00:00', tz) : null, endsAt: f.end ? zonedIso(addDaysTo(f.end, 1), '00:00', tz) : null, sortOrder: f.sortOrder,
    };
    try {
      if (banner) await api.updateBanner(banner.id, body);
      else await api.createBanner(body);
      flash(banner ? '已儲存廣告' : '已新增廣告');
      onDone();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={banner ? '編輯輪播廣告' : '新增輪播廣告'} onClose={onClose}>
      <div className="mk-banner-img preview" style={f.imageUrl ? { backgroundImage: `url(${f.imageUrl})` } : undefined}>
        <div className="mk-banner-cap"><b>{f.title || '廣告標題'}</b>{f.subtitle && <span>{f.subtitle}</span>}</div>
      </div>
      <form className="crs-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="span2"><span>標題</span><input value={f.title} maxLength={40} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label className="span2"><span>副標</span><input value={f.subtitle} maxLength={80} onChange={(e) => setF({ ...f, subtitle: e.target.value })} /></label>
        <label className="span2"><span>圖片網址<em className="muted">建議 16:7 橫幅</em></span><input value={f.imageUrl} placeholder="https://… 或 /coaches/mia-photo.jpg" onChange={(e) => setF({ ...f, imageUrl: e.target.value })} /></label>
        <label className="span2"><span>點擊連結<em className="muted">選填</em></span><input value={f.linkUrl} placeholder="https://…" onChange={(e) => setF({ ...f, linkUrl: e.target.value })} /></label>
        <label><span>開始日期<em className="muted">空白＝即日起</em></span><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        <label><span>結束日期<em className="muted">空白＝不限</em></span><input type="date" value={f.end} min={f.start || undefined} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        <label><span>排序<em className="muted">數字小的先顯示</em></span><input type="number" min={0} value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></label>
        <div className="crs-actions span2">
          <button type="button" className="press staff-action" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="press staff-action strong" disabled={busy || !f.title.trim()}>{busy ? '儲存中…' : '儲存'}</button>
        </div>
      </form>
    </Sheet>
  );
}

// ================= 折扣碼 =================

const discountLabel = (c: { kind: 'PERCENT' | 'AMOUNT'; value: number }) => (c.kind === 'PERCENT' ? `${c.value}% off（${(100 - c.value) / 10} 折）`.replace('.0 折', ' 折') : `折 ${money(c.value)}`);

function couponState(c: CouponRow): { label: string; tone: string } {
  const now = Date.now();
  if (!c.active) return { label: '停用', tone: 'off' };
  if (c.endsAt && Date.parse(c.endsAt) <= now) return { label: '已過期', tone: 'off' };
  if (c.startsAt && Date.parse(c.startsAt) > now) return { label: '未開始', tone: 'later' };
  if (c.usageLimit !== null && c.usedCount >= c.usageLimit) return { label: '已用完', tone: 'soon' };
  return { label: '可使用', tone: 'live' };
}

function Coupons({ api, tz, flash }: { api: StaffApi; tz: string; flash: Props['flash'] }) {
  const [data, setData] = useState<{ canEdit: boolean; coupons: CouponRow[] } | null>(null);
  const [edit, setEdit] = useState<CouponRow | 'new' | null>(null);
  const load = useCallback(() => api.coupons().then(setData, (e) => flash(errorMessage(e), true)), [api, flash]);
  useEffect(() => void load(), [load]);
  const list = data?.coupons ?? [];
  const totals = list.reduce((s, c) => ({ orders: s.orders + c.stats.orders, discount: s.discount + c.stats.discount, revenue: s.revenue + c.stats.revenue }), { orders: 0, discount: 0, revenue: 0 });

  return (
    <>
      <div className="lst-stats mk-stats">
        <div className="lst-stat"><b className="serif">{data ? list.filter((c) => couponState(c).label === '可使用').length : '–'}</b><span>可使用的折扣碼</span></div>
        <div className="lst-stat"><b className="serif">{data ? totals.orders : '–'}</b><span>使用次數</span></div>
        <div className="lst-stat"><b className="serif">{data ? money(totals.discount) : '–'}</b><span>總折抵金額</span></div>
        <div className="lst-stat"><b className="serif">{data ? money(totals.revenue) : '–'}</b><span>帶動營收</span></div>
      </div>
      <section className="ins-card lst-card">
        <div className="ins-card-head">
          <span className="serif">折扣碼</span>
          <span className="muted" style={{ fontSize: 13 }}>在「銷售與 POS」結帳時輸入</span>
          {data?.canEdit && <button className="press staff-action strong crs-add" onClick={() => setEdit('new')}><IconPlus size={16} /> 新增折扣碼</button>}
        </div>
        {!data ? <div className="skeleton" style={{ height: 240, borderRadius: 14 }} /> : list.length === 0 ? (
          <div className="empty" style={{ padding: '36px 10px' }}><IconTicketCut size={28} style={{ color: 'var(--muted)' }} /><span className="muted">還沒有折扣碼。</span></div>
        ) : (
          <div className="lst-table-wrap">
            <table className="lst-table mk-coupons">
              <thead><tr><th>折扣碼</th><th>優惠</th><th>使用條件</th><th>期間</th><th>使用量</th><th>成效</th><th>狀態</th>{data.canEdit && <th />}</tr></thead>
              <tbody>
                {list.map((c) => {
                  const st = couponState(c);
                  const pct = c.usageLimit ? Math.min(100, Math.round((c.usedCount / c.usageLimit) * 100)) : 0;
                  return (
                    <tr key={c.id} className={st.tone === 'off' ? 'off' : ''}>
                      <td><code className="mk-code">{c.code}</code><small className="muted">{c.name}</small></td>
                      <td><b>{discountLabel(c)}</b></td>
                      <td>{c.minSpend ? `滿 ${money(c.minSpend)}` : '無門檻'}</td>
                      <td>{c.startsAt ? fmtYmd(localDateOf(c.startsAt, tz)) : '即日起'}<small className="muted">至 {c.endsAt ? fmtYmd(localDateOf(c.endsAt, tz)) : '不限'}</small></td>
                      <td>
                        {c.usedCount}{c.usageLimit ? ` / ${c.usageLimit}` : ' 次'}
                        {c.usageLimit ? <span className="mk-bar"><i style={{ width: `${pct}%` }} /></span> : <small className="muted">不限次數</small>}
                      </td>
                      <td>{c.stats.orders ? <><b>{money(c.stats.revenue)}</b><small className="muted">{c.stats.orders} 筆・折抵 {money(c.stats.discount)}</small></> : <span className="muted">尚未使用</span>}</td>
                      <td><span className={`staff-chip tone-${st.tone}`}>{st.label}</span></td>
                      {data.canEdit && <td><button className="press staff-action" onClick={() => setEdit(c)}>編輯</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {edit && <CouponSheet api={api} tz={tz} flash={flash} coupon={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); void load(); }} />}
    </>
  );
}

function CouponSheet({ api, tz, flash, coupon, onClose, onDone }: { api: StaffApi; tz: string; flash: Props['flash']; coupon: CouponRow | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    code: coupon?.code ?? '', name: coupon?.name ?? '', kind: coupon?.kind ?? ('AMOUNT' as 'PERCENT' | 'AMOUNT'), value: coupon ? String(coupon.value) : '',
    minSpend: coupon?.minSpend ? String(coupon.minSpend) : '', usageLimit: coupon?.usageLimit ? String(coupon.usageLimit) : '',
    start: coupon?.startsAt ? localDateOf(coupon.startsAt, tz) : '', end: coupon?.endsAt ? localDateOf(addDaysIso(coupon.endsAt, -1), tz) : '', active: coupon?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const value = Number(f.value);
  const okValue = Number.isInteger(value) && value >= 1 && value <= (f.kind === 'PERCENT' ? 100 : 1_000_000);
  const ok = /^[A-Za-z0-9_-]{3,20}$/.test(f.code.trim()) && f.name.trim() && okValue;
  const posInt = (v: string) => (v.trim() ? Math.max(1, Math.floor(Number(v) || 1)) : null);
  async function save() {
    if (!ok || busy) return;
    setBusy(true);
    const body: CouponInput = {
      code: f.code.trim().toUpperCase(), name: f.name.trim(), kind: f.kind, value, minSpend: posInt(f.minSpend), usageLimit: posInt(f.usageLimit),
      startsAt: f.start ? zonedIso(f.start, '00:00', tz) : null, endsAt: f.end ? zonedIso(addDaysTo(f.end, 1), '00:00', tz) : null, active: f.active,
    };
    try {
      if (coupon) await api.updateCoupon(coupon.id, body);
      else await api.createCoupon(body);
      flash(coupon ? `已儲存 ${body.code}` : `已新增折扣碼 ${body.code}`);
      onDone();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={coupon ? `編輯折扣碼 ${coupon.code}` : '新增折扣碼'} onClose={onClose}>
      <form className="crs-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label><span>折扣碼<em className="muted">3–20 碼英數字</em></span><input value={f.code} maxLength={20} placeholder="WELCOME200" style={{ textTransform: 'uppercase', fontFamily: 'ui-monospace, monospace' }} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\s/g, '') })} /></label>
        <label><span>名稱</span><input value={f.name} maxLength={40} placeholder="新會員折 200" onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <div className="crs-field">
          <span>優惠方式</span>
          <div className="crs-chips">
            {([['AMOUNT', '折抵金額'], ['PERCENT', '百分比折扣']] as const).map(([k, l]) => <button type="button" key={k} className={`press${f.kind === k ? ' on' : ''}`} onClick={() => setF({ ...f, kind: k })}>{l}</button>)}
          </div>
        </div>
        <label><span>{f.kind === 'PERCENT' ? '折扣 %（例 15 = 85 折）' : '折抵金額（元）'}</span><input type="number" min={1} max={f.kind === 'PERCENT' ? 100 : undefined} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></label>
        <label><span>最低消費<em className="muted">空白＝無門檻</em></span><input type="number" min={1} value={f.minSpend} onChange={(e) => setF({ ...f, minSpend: e.target.value })} /></label>
        <label><span>使用上限<em className="muted">空白＝不限次數</em></span><input type="number" min={1} value={f.usageLimit} onChange={(e) => setF({ ...f, usageLimit: e.target.value })} /></label>
        <label><span>開始日期</span><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        <label><span>結束日期</span><input type="date" value={f.end} min={f.start || undefined} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        <div className="crs-field span2" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Toggle on={f.active} label="啟用" onChange={(v) => setF({ ...f, active: v })} /><span>{f.active ? '啟用中' : '已停用'}</span>
        </div>
        {coupon && <p className="crs-summary span2">已使用 {coupon.usedCount} 次；上限不能低於已使用次數。</p>}
        <div className="crs-actions span2">
          <button type="button" className="press staff-action" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="press staff-action strong" disabled={!ok || busy}>{busy ? '儲存中…' : '儲存'}</button>
        </div>
      </form>
    </Sheet>
  );
}

const addDaysIso = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString();
