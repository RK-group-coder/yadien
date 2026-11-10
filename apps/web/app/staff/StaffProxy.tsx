'use client';
import SearchSelect from "../components/SearchSelect";

import { useEffect, useMemo, useState } from 'react';
import { errorMessage } from '../member/errors';
import { addDaysTo, coachTypeLabel, fmtDate, localTimeOf } from '../member/format';
import { IconBack, IconChevron } from '../member/icons';
import { MemberPicker, newKey, Sheet, type PickedMember } from './StaffShared';
import type { CourseCatalog, MemberDetail, PayOption, ProxyPay, ScheduleSession, StaffApi } from './staffApi';

interface Props { api: StaffApi; tz: string; today: string; flash: (m: string, e?: boolean) => void; member?: PickedMember | null; onClose: () => void; onDone: () => void }

const toPay = (o: { paymentSource: 'WALLET' | 'MEMBERSHIP'; id: string }): ProxyPay =>
  o.paymentSource === 'WALLET' ? { paymentSource: 'WALLET', walletId: o.id } : { paymentSource: 'MEMBERSHIP', membershipId: o.id };

function PayChoices({ options, value, onChange }: { options: PayOption[] | null; value: string | null; onChange: (id: string) => void }) {
  if (!options) return <div className="skeleton" style={{ height: 60, borderRadius: 12 }} />;
  if (!options.length) return <p className="staff-warn" style={{ fontSize: 13, margin: 0 }}>這位會員沒有可用的方案或堂數，請先到「銷售 POS」儲值。</p>;
  return (
    <div className="proxy-pays">
      {options.map((o) => (
        <button type="button" key={o.id} disabled={!o.ok} className={`press${value === o.id ? ' on' : ''}`} onClick={() => onChange(o.id)}>
          <b>{o.label}</b>
          <span className="muted">{o.paymentSource === 'WALLET' ? '堂數／點數' : '月費方案'} · {o.detail}</span>
          {o.reason && <span className="staff-warn">{o.reason}</span>}
        </button>
      ))}
    </div>
  );
}

/** 代約團課: member → day → class → how to pay → book. */
export function ProxyGroupSheet({ api, tz, today, flash, member: preset, onClose, onDone }: Props) {
  const [member, setMember] = useState<PickedMember | null>(preset ?? null);
  const [date, setDate] = useState(today);
  const [sessions, setSessions] = useState<ScheduleSession[] | null>(null);
  const [sel, setSel] = useState<ScheduleSession | null>(null);
  const [options, setOptions] = useState<PayOption[] | null>(null);
  const [pay, setPay] = useState<string | null>(null);
  const [key] = useState(newKey);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSessions(null);
    api.schedule(date, 1).then((r) => setSessions(r.sessions.filter((s) => s.status === 'NORMAL' && s.course.type === 'GROUP' && new Date(s.startAt).getTime() > Date.now())), (e) => flash(errorMessage(e), true));
  }, [api, date, flash]);
  useEffect(() => {
    setOptions(null);
    setPay(null);
    if (!member || !sel) return;
    api.paymentOptions(member.id, sel.id).then((r) => {
      setOptions(r.options);
      setPay(r.options.find((o) => o.ok)?.id ?? null);
    }, (e) => flash(errorMessage(e), true));
  }, [api, member, sel, flash]);

  async function submit() {
    const o = options?.find((x) => x.id === pay);
    if (!member || !sel || !o || busy) return;
    setBusy(true);
    try {
      await api.proxyBook(member.id, sel.id, toPay(o), key);
      flash(`已替 ${member.name} 預約 ${localTimeOf(sel.startAt, tz)} ${sel.course.name}`);
      onDone();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="代約團課" onClose={() => !busy && onClose()} wide>
      <div className="crs-form">
        <div className="crs-field span2"><span>1. 會員</span><MemberPicker api={api} value={member} onChange={setMember} flash={flash} /></div>
        <div className="crs-field span2">
          <span>2. 選擇課程</span>
          <div className="staff-day" role="group" aria-label="日期" style={{ alignSelf: 'flex-start' }}>
            <button type="button" className="press staff-day-btn" disabled={date <= today} onClick={() => { setDate(addDaysTo(date, -1)); setSel(null); }} aria-label="前一天"><IconBack size={18} /></button>
            <span className="staff-day-label" style={{ display: 'flex', alignItems: 'center' }}>{date === today ? '今天' : fmtDate(date)}</span>
            <button type="button" className="press staff-day-btn" onClick={() => { setDate(addDaysTo(date, 1)); setSel(null); }} aria-label="後一天"><IconChevron size={18} /></button>
          </div>
          {!sessions ? <div className="skeleton" style={{ height: 80, borderRadius: 12 }} /> : sessions.length === 0 ? <p className="muted" style={{ fontSize: 13, margin: 0 }}>這天沒有可預約的團課。</p> : (
            <div className="proxy-sessions">
              {sessions.map((s) => {
                const full = s.bookedCount >= s.capacity;
                return (
                  <button type="button" key={s.id} disabled={full} className={`press${sel?.id === s.id ? ' on' : ''}`} onClick={() => setSel(s)}>
                    <b className="serif">{localTimeOf(s.startAt, tz)}</b>
                    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                      <b>{s.course.name}</b>
                      <span className="muted" style={{ fontSize: 12 }}>{s.coach.name} · {s.room.name} · {s.minutes} 分</span>
                    </span>
                    <span className={full ? 'staff-warn' : 'muted'} style={{ fontSize: 13 }}>{full ? '額滿' : `${s.bookedCount}/${s.capacity}`}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {member && sel && <div className="crs-field span2"><span>3. 扣抵方式</span><PayChoices options={options} value={pay} onChange={setPay} /></div>}
        <p className="crs-summary span2">與會員自己預約的規則相同：會檢查名額、堂數／額度、繳費狀態與開放預約時間。請依實際使用情況進行核銷。</p>
        <div className="crs-actions span2">
          <button type="button" className="press staff-action" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="press staff-action strong" disabled={!member || !sel || !pay || busy} onClick={() => void submit()}>{busy ? '預約中…' : '確定代約'}</button>
        </div>
      </div>
    </Sheet>
  );
}

/** 約私課: member → private course, coach, room, time → how to pay → opens the slot and books it. */
export function ProxyPrivateSheet({ api, tz, today, flash, member: preset, onClose, onDone }: Props) {
  const [member, setMember] = useState<PickedMember | null>(preset ?? null);
  const [cat, setCat] = useState<CourseCatalog | null>(null);
  const [detail, setDetail] = useState<MemberDetail | null>(null);
  const [f, setF] = useState({ courseId: '', coachId: '', roomId: '', date: addDaysTo(today, 1), time: '10:00', minutes: 60 });
  const [pay, setPay] = useState<string | null>(null);
  const [key] = useState(newKey);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.courses().then((c) => {
      setCat(c);
      const course = c.categories.flatMap((x) => x.courses.map((k) => ({ ...k, categoryId: x.id }))).find((k) => k.type === 'PRIVATE' && k.active);
      if (course) {
        const coach = c.coaches.find((x) => x.categoryIds.includes(course.categoryId));
        const room = [...c.rooms].sort((a, b) => a.capacity - b.capacity)[0];
        setF((p) => ({ ...p, courseId: course.id, coachId: coach?.id ?? '', roomId: room?.id ?? '', minutes: course.defaultMinutes }));
      }
    }, (e) => flash(errorMessage(e), true));
  }, [api, flash]);
  useEffect(() => {
    setDetail(null);
    setPay(null);
    if (member) api.memberDetail(member.id).then(setDetail, (e) => flash(errorMessage(e), true));
  }, [api, member, flash]);

  const privates = useMemo(() => cat?.categories.flatMap((x) => x.courses.filter((k) => k.type === 'PRIVATE' && k.active).map((k) => ({ ...k, categoryId: x.id, categoryName: x.name }))) ?? [], [cat]);
  const course = privates.find((k) => k.id === f.courseId);
  const coaches = cat?.coaches.filter((c) => course && c.categoryIds.includes(course.categoryId)) ?? [];
  const options: PayOption[] | null = detail
    ? [
        ...detail.memberships.filter((m) => m.status === 'ACTIVE').map((m) => ({ paymentSource: 'MEMBERSHIP' as const, id: m.id, label: m.passPlan.name, detail: '月費方案額度（依方案是否包含此類課程）', ok: true })),
        ...detail.wallets.filter((w) => w.usable).map((w) => ({ paymentSource: 'WALLET' as const, id: w.id, label: w.ticketType.name, detail: `剩 ${w.balance}`, ok: true })),
      ]
    : null;

  async function submit() {
    const o = options?.find((x) => x.id === pay);
    if (!member || !course || !o || busy) return;
    setBusy(true);
    try {
      await api.proxyPrivate({ memberId: member.id, courseId: f.courseId, coachId: f.coachId, roomId: f.roomId, date: f.date, time: f.time, minutes: f.minutes, ...toPay(o) }, key);
      flash(`已替 ${member.name} 約好 ${fmtDate(f.date)} ${f.time} ${course.name}`);
      onDone();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="約私課" onClose={() => !busy && onClose()} wide>
      {!cat ? <div className="skeleton" style={{ height: 240, borderRadius: 14 }} /> : privates.length === 0 ? (
        <p className="muted">尚未設定私人課程。請先到「課程管理 → 課程項目」新增形式為「私人課」的課程。</p>
      ) : (
        <form className="crs-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="crs-field span2"><span>1. 會員</span><MemberPicker api={api} value={member} onChange={setMember} flash={flash} /></div>
          <label className="span2">
            <span>2. 私人課程</span>
            <SearchSelect value={f.courseId} onChange={(e) => { const k = privates.find((x) => x.id === e.target.value)!; setF({ ...f, courseId: k.id, minutes: k.defaultMinutes, coachId: cat.coaches.find((c) => c.categoryIds.includes(k.categoryId))?.id ?? '' }); }}>
              {privates.map((k) => <option key={k.id} value={k.id}>{k.name}（{k.categoryName}）</option>)}
            </SearchSelect>
          </label>
          <label>
            <span>教練{coaches.length === 0 && <em className="staff-warn">沒有可教的教練</em>}</span>
            <SearchSelect value={f.coachId} onChange={(e) => setF({ ...f, coachId: e.target.value })}>
              {coaches.map((c) => <option key={c.id} value={c.id}>{c.name}（{coachTypeLabel(c.type)}）</option>)}
            </SearchSelect>
          </label>
          <label>
            <span>教室</span>
            <SearchSelect value={f.roomId} onChange={(e) => setF({ ...f, roomId: e.target.value })}>
              {cat.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}{r.tier === 'VIP' ? '（VIP）' : ''}</option>)}
            </SearchSelect>
          </label>
          <label><span>日期</span><input type="date" min={today} value={f.date} onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></label>
          <label><span>時間</span><input type="time" step={300} value={f.time} onChange={(e) => e.target.value && setF({ ...f, time: e.target.value })} /></label>
          {member && <div className="crs-field span2"><span>3. 扣抵方式</span><PayChoices options={options} value={pay} onChange={setPay} /></div>}
          <p className="crs-summary span2">會開一堂只限 1 人的私人課並替會員預約；教練或教室這個時段已有課時無法預約。扣款失敗時這堂課不會保留。</p>
          <div className="crs-actions span2">
            <button type="button" className="press staff-action" onClick={onClose} disabled={busy}>取消</button>
            <button type="submit" className="press staff-action strong" disabled={!member || !course || !f.coachId || !f.roomId || !pay || busy}>{busy ? '預約中…' : '確定約課'}</button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
