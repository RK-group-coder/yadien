'use client';
import SearchSelect from "../components/SearchSelect";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { errorMessage } from '../member/errors';
import { addDaysTo, fmtDate, isProvisional, localTimeOf, money } from '../member/format';
import { IconBack, IconChevron, IconMinus, IconPlus } from '../member/icons';
import { MemberPicker, newKey, type PickedMember } from './StaffShared';
import type { DaySales, PaymentMethod, PosCatalog, SaleItemKind, SaleRow, StaffApi } from './staffApi';

/**
 * 銷售 POS: 收銀 (月費方案 / 儲值方案 / 商品 → cart → 結帳), 今日銷售 (日結 totals per payment method)
 * and 商品設定. Prices come from the server at checkout; the cart only shows them.
 */
export interface StaffPosProps {
  api: StaffApi;
  tz: string;
  today: string;
  flash: (msg: string, error?: boolean) => void;
  /** member handed over from 會員 → 儲值 */
  preset: PickedMember | null;
  onPresetUsed: () => void;
  view: View;
  onViewChange: (view: View) => void;
}

type View = 'till' | 'sales' | 'products';
type Shelf = 'PASS_PLAN' | 'TICKET_PLAN' | 'PRODUCT';
interface Line { kind: SaleItemKind; refId: string; name: string; price: number; qty: number; note?: string }

export const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: '現金', CARD: '信用卡', TRANSFER: '轉帳', OTHER: '其他' };
const KIND_LABEL: Record<SaleItemKind, string> = { PASS_PLAN: '月費方案', TICKET_PLAN: '儲值方案', PRODUCT: '商品' };

export default function StaffPos({ api, tz, today, flash, preset, onPresetUsed, view, onViewChange }: StaffPosProps) {
  const [cat, setCat] = useState<PosCatalog | null>(null);
  const load = useCallback(async () => {
    try {
      setCat(await api.posCatalog());
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => void load(), [load]);

  return (
    <div className="staff-board">
      <div className="ins-head">
        <div className="ins-seg" role="tablist" aria-label="銷售">
          {([['till', '收銀結帳'], ['sales', '今日銷售'], ['products', '商品設定']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={`press${view === k ? ' on' : ''}`} onClick={() => onViewChange(k)}>{l}</button>
          ))}
        </div>
      </div>
      {!cat ? <div className="skeleton" style={{ height: 420, borderRadius: 20 }} /> : (
        <>
          {view === 'till' && <Till api={api} cat={cat} flash={flash} preset={preset} onPresetUsed={onPresetUsed} onSold={() => undefined} />}
          {view === 'sales' && <Sales api={api} tz={tz} today={today} flash={flash} />}
          {view === 'products' && <Products api={api} cat={cat} flash={flash} reload={load} />}
        </>
      )}
    </div>
  );
}

function Till({ api, cat, flash, preset, onPresetUsed, onSold }: { api: StaffApi; cat: PosCatalog; flash: (m: string, e?: boolean) => void; preset: PickedMember | null; onPresetUsed: () => void; onSold: () => void }) {
  const [shelf, setShelf] = useState<Shelf>(preset ? 'TICKET_PLAN' : 'PASS_PLAN');
  const [prodCat, setProdCat] = useState<string | 'ALL'>('ALL');
  const [member, setMember] = useState<PickedMember | null>(preset);
  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SaleRow | null>(null);

  useEffect(() => {
    if (preset) {
      setMember(preset);
      setShelf('TICKET_PLAN');
      onPresetUsed();
    }
  }, [preset, onPresetUsed]);

  const subtotal = lines.reduce((n, l) => n + l.price * l.qty, 0);
  const total = Math.max(0, subtotal - discount);
  const needsMember = lines.some((l) => l.kind !== 'PRODUCT');
  const canPay = lines.length > 0 && discount <= subtotal && (!needsMember || !!member) && !busy;

  function add(l: Omit<Line, 'qty'>) {
    setDone(null);
    setLines((cur) => {
      const ex = cur.find((x) => x.kind === l.kind && x.refId === l.refId);
      if (l.kind === 'PASS_PLAN') {
        if (cur.some((x) => x.kind === 'PASS_PLAN')) {
          flash('一次結帳只能購買一個月費方案', true);
          return cur;
        }
        return [...cur, { ...l, qty: 1 }];
      }
      return ex ? cur.map((x) => (x === ex ? { ...x, qty: Math.min(99, x.qty + 1) } : x)) : [...cur, { ...l, qty: 1 }];
    });
    setKey(newKey());
  }
  const setQty = (i: number, qty: number) => {
    setLines((cur) => (qty <= 0 ? cur.filter((_, j) => j !== i) : cur.map((x, j) => (j === i ? { ...x, qty: Math.min(99, qty) } : x))));
    setKey(newKey());
  };

  async function pay() {
    if (!canPay) return;
    setBusy(true);
    try {
      const sale = await api.checkout({ memberId: member?.id ?? null, items: lines.map((l) => ({ kind: l.kind, refId: l.refId, qty: l.qty })), discount, paymentMethod: method, note: note.trim() || undefined }, key);
      flash(`結帳完成，收款 ${money(sale.total)}（${METHOD_LABEL[method]}）`);
      setDone(sale);
      setLines([]);
      setDiscount(0);
      setNote('');
      setKey(newKey());
      onSold();
    } catch (e) {
      flash(errorMessage(e), true); // same key on retry: a network retry never charges twice
    } finally {
      setBusy(false);
    }
  }

  const products = cat.products.filter((p) => p.active && (prodCat === 'ALL' || p.categoryId === prodCat));
  return (
    <div className="pos">
      <section className="pos-shelf">
        <div className="ins-seg crs-mini" role="tablist" aria-label="商品類型">
          {([['PASS_PLAN', `月費方案 ${cat.passPlans.length}`], ['TICKET_PLAN', `儲值方案 ${cat.ticketPlans.length}`], ['PRODUCT', `商品 ${cat.products.filter((p) => p.active).length}`]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={shelf === k} className={`press${shelf === k ? ' on' : ''}`} onClick={() => setShelf(k)}>{l}</button>
          ))}
        </div>
        {shelf === 'PRODUCT' && (
          <div className="crs-chips" style={{ marginTop: 10 }}>
            <button className={`press${prodCat === 'ALL' ? ' on' : ''}`} onClick={() => setProdCat('ALL')}>全部</button>
            {cat.categories.map((c) => <button key={c.id} className={`press${prodCat === c.id ? ' on' : ''}`} onClick={() => setProdCat(c.id)}>{c.name}</button>)}
          </div>
        )}
        <div className="pos-grid">
          {shelf === 'PASS_PLAN' && cat.passPlans.map((p) => (
            <button key={p.id} className="press pos-item k-pass" disabled={p.monthlyPrice === null} onClick={() => add({ kind: 'PASS_PLAN', refId: p.id, name: p.name, price: Number(p.monthlyPrice), note: '首月' })}>
              <span className="pos-item-kind">月費方案</span>
              <b>{p.name}</b>
              <span className="muted">{p.contractMonths ? `綁約 ${p.contractMonths} 個月` : '無綁約'} · {p.billingMode === 'RECURRING' ? '自動扣款' : '每月繳費'}</span>
              <span className="pos-item-price serif">{p.monthlyPrice ? money(p.monthlyPrice) : '未定價'}<small>/月{isProvisional(p.name) ? '（暫定）' : ''}</small></span>
            </button>
          ))}
          {shelf === 'TICKET_PLAN' && cat.ticketPlans.map((p) => (
            <button key={p.id} className="press pos-item k-ticket" disabled={p.price === null} onClick={() => add({ kind: 'TICKET_PLAN', refId: p.id, name: p.name, price: Number(p.price) })}>
              <span className="pos-item-kind">{p.ticketType.name}</span>
              <b>{p.name}</b>
              <span className="muted">{p.credits} 堂 · 效期 {p.validDays} 天{p.ticketType.category ? ` · 限${p.ticketType.category.name}` : ''}</span>
              <span className="pos-item-price serif">{p.price ? money(p.price) : '未定價'}</span>
            </button>
          ))}
          {shelf === 'PRODUCT' && products.map((p) => (
            <button key={p.id} className="press pos-item" onClick={() => add({ kind: 'PRODUCT', refId: p.id, name: p.name, price: Number(p.price) })}>
              <span className="pos-item-kind">{cat.categories.find((c) => c.id === p.categoryId)?.name ?? '商品'}</span>
              <b>{p.name}</b>
              <span className="pos-item-price serif">{money(p.price)}</span>
            </button>
          ))}
          {shelf === 'PRODUCT' && products.length === 0 && <p className="muted" style={{ fontSize: 14 }}>沒有上架中的商品，可到「商品設定」新增。</p>}
        </div>
      </section>

      <aside className="pos-cart" aria-label="購物單" data-form-flow="checkout">
        <div className="ins-card-head"><span className="serif">購物單</span>{lines.length > 0 && <button className="crs-link" onClick={() => { setLines([]); setDiscount(0); }}>清空</button>}</div>
        <div className="crs-field">
          <span>會員{needsMember && !member && <em className="staff-warn">方案需要指定會員</em>}</span>
          <MemberPicker api={api} value={member} onChange={(m) => { setMember(m); setKey(newKey()); }} flash={flash} placeholder="搜尋會員（買商品可不選）" />
        </div>
        {lines.length === 0 ? (
          <div className="pos-empty muted">{done ? <>已完成一筆 {money(done.total)} 的結帳。<br />點左側品項開始下一筆。</> : '點左側的方案或商品加入購物單'}</div>
        ) : (
          <ul className="pos-lines">
            {lines.map((l, i) => (
              <li key={`${l.kind}-${l.refId}`}>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                  <b>{l.name}{l.note ? `（${l.note}）` : ''}</b>
                  <span className="muted" style={{ fontSize: 12 }}>{KIND_LABEL[l.kind]} · {money(l.price)}</span>
                </span>
                {l.kind === 'PASS_PLAN' ? <span className="muted">× 1</span> : (
                  <span className="pos-qty">
                    <button className="press" onClick={() => setQty(i, l.qty - 1)} aria-label="減少"><IconMinus size={14} /></button>
                    <b>{l.qty}</b>
                    <button className="press" onClick={() => setQty(i, l.qty + 1)} aria-label="增加"><IconPlus size={14} /></button>
                  </span>
                )}
                <b className="pos-line-total">{money(l.price * l.qty)}</b>
              </li>
            ))}
          </ul>
        )}
        <div className="pos-sum">
          <div><span>小計</span><b>{money(subtotal)}</b></div>
          <label><span>折扣</span><input type="number" min={0} max={subtotal} step={10} value={discount || ''} placeholder="0" onChange={(e) => { setDiscount(Math.max(0, Math.round(Number(e.target.value) || 0))); setKey(newKey()); }} /></label>
          <div className="pos-total"><span>應收</span><b className="serif">{money(total)}</b></div>
        </div>
        <div className="crs-field">
          <span>付款方式<em className="muted">信用卡／轉帳為人工登記，未串接金流</em></span>
          <div className="crs-chips">
            {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
              <button key={m} className={`press${method === m ? ' on' : ''}`} onClick={() => { setMethod(m); setKey(newKey()); }}>{METHOD_LABEL[m]}</button>
            ))}
          </div>
        </div>
        <input className="pos-note" placeholder="備註（選填）" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="press pos-pay" data-form-flow-submit disabled={!canPay} onClick={() => void pay()}>
          {busy ? '結帳中…' : `結帳 ${money(total) ?? ''}`}
        </button>
        {needsMember && member && <p className="muted" style={{ fontSize: 12, margin: 0 }}>結帳後方案會立即加到 {member.name} 的帳上。</p>}
      </aside>
    </div>
  );
}

function Sales({ api, tz, today, flash }: { api: StaffApi; tz: string; today: string; flash: (m: string, e?: boolean) => void }) {
  const [date, setDate] = useState(today);
  const [data, setData] = useState<DaySales | null>(null);
  useEffect(() => {
    setData(null);
    api.daySales(date).then(setData, (e) => flash(errorMessage(e), true));
  }, [api, date, flash]);
  return (
    <>
      <div className="ins-head">
        <div className="staff-day" role="group" aria-label="日期">
          <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(date, -1))} aria-label="前一天"><IconBack size={18} /></button>
          <button className="press staff-day-label" onClick={() => setDate(today)}>{date === today ? '今天' : fmtDate(date)}</button>
          <button className="press staff-day-btn" onClick={() => setDate(addDaysTo(date, 1))} disabled={date >= today} aria-label="後一天"><IconChevron size={18} /></button>
        </div>
        {data?.onlyMine && <span className="muted" style={{ fontSize: 12 }}>你的角色只能看到自己結的帳</span>}
      </div>
      <div className="lst-stats">
        <div className="lst-stat on"><b className="serif">{data ? money(data.total) : '–'}</b><span>當日營收 · {data?.count ?? 0} 筆</span></div>
        {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
          <div key={m} className="lst-stat"><b className="serif">{data ? money(data.byMethod[m]) : '–'}</b><span>{METHOD_LABEL[m]}</span></div>
        )).slice(0, 4)}
      </div>
      <section className="ins-card lst-card">
        <div className="ins-card-head"><span className="serif">銷售明細</span></div>
        {!data ? <div className="skeleton" style={{ height: 200, borderRadius: 14 }} /> : data.sales.length === 0 ? <p className="muted" style={{ fontSize: 14 }}>這天沒有銷售紀錄。</p> : (
          <div className="lst-table-wrap">
            <table className="lst-table">
              <thead><tr><th>時間</th><th>會員</th><th>品項</th><th>付款</th><th>金額</th><th>經手人</th></tr></thead>
              <tbody>
                {data.sales.map((s) => (
                  <tr key={s.id}>
                    <td>{localTimeOf(s.createdAt, tz)}</td>
                    <td>{s.member ? <><b>{s.member.name}</b><small className="muted">{s.member.phone}</small></> : <span className="muted">非會員</span>}</td>
                    <td>{s.items.map((i) => <span key={i.id} className="lst-wallet">{i.name} × {i.qty}</span>)}{s.note && <small className="muted">備註：{s.note}</small>}</td>
                    <td>{METHOD_LABEL[s.paymentMethod]}</td>
                    <td><b>{money(s.total)}</b>{Number(s.discount) > 0 && <small className="muted">折 {money(s.discount)}</small>}</td>
                    <td className="muted">{s.staffName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Products({ api, cat, flash, reload }: { api: StaffApi; cat: PosCatalog; flash: (m: string, e?: boolean) => void; reload: () => Promise<void> }) {
  const [draft, setDraft] = useState<{ id: string | null; name: string; price: number; categoryId: string | null; active: boolean } | null>(null);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const byCat = useMemo(() => [...cat.categories.map((c) => ({ ...c, items: cat.products.filter((p) => p.categoryId === c.id) })), { id: '', name: '未分類', items: cat.products.filter((p) => !p.categoryId) }].filter((c) => c.items.length || c.id), [cat]);

  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const body = { name: draft.name.trim(), price: draft.price, categoryId: draft.categoryId, active: draft.active };
      if (draft.id) await api.updateProduct(draft.id, body);
      else await api.createProduct(body);
      flash(`已儲存「${body.name}」`);
      setDraft(null);
      await reload();
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  async function addCategory() {
    if (!newCat?.trim()) return;
    try {
      await api.createProductCategory(newCat.trim());
      setNewCat(null);
      await reload();
    } catch (e) {
      flash(errorMessage(e), true);
    }
  }

  return (
    <div className="crs-catalog">
      <div className="crs-cat-list">
        {cat.canManage && (
          <div className="crs-cat-tools">
            <button className="press staff-action strong" onClick={() => setDraft({ id: null, name: '', price: 0, categoryId: cat.categories[0]?.id ?? null, active: true })}><IconPlus size={16} /> 新增商品</button>
            {newCat === null ? <button className="press staff-action" onClick={() => setNewCat('')}>新增類別</button> : (
              <form className="crs-newcat" onSubmit={(e) => { e.preventDefault(); void addCategory(); }}>
                <input autoFocus maxLength={20} placeholder="類別名稱" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
                <button className="press staff-action strong" disabled={!newCat.trim()}>新增</button>
                <button type="button" className="press staff-action" onClick={() => setNewCat(null)}>取消</button>
              </form>
            )}
          </div>
        )}
        <p className="muted" style={{ fontSize: 12, margin: '0 4px' }}>商品為全品牌共用。月費方案與儲值方案的價格在方案設定中管理。</p>
        {byCat.map((c) => (
          <section key={c.id || 'none'} className="crs-cat">
            <div className="crs-cat-head"><span className="serif">{c.name}</span><span className="muted" style={{ fontSize: 12 }}>{c.items.length} 項</span></div>
            {c.items.map((p) => (
              <button key={p.id} className={`press crs-course-main crs-course${p.active ? '' : ' inactive'}${draft?.id === p.id ? ' on' : ''}`} style={{ flexDirection: 'row', alignItems: 'center' }}
                onClick={() => setDraft({ id: p.id, name: p.name, price: Number(p.price), categoryId: p.categoryId, active: p.active })}>
                <b style={{ flex: 1 }}>{p.name}{!p.active && <span className="muted">（已下架）</span>}</b>
                <span className="serif">{money(p.price)}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
      <section className="staff-contract-detail crs-editor">
        {!draft ? (
          <div className="empty" style={{ padding: '40px 10px' }}><span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>選擇或新增一個商品</span></div>
        ) : (
          <form className="crs-form" onSubmit={(e) => { e.preventDefault(); if (draft.name.trim() && cat.canManage) void save(); }}>
            <label className="span2"><span>商品名稱</span><input value={draft.name} maxLength={40} disabled={!cat.canManage} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label><span>價格（NT$）</span><input type="number" min={0} step={10} value={draft.price} disabled={!cat.canManage} onChange={(e) => setDraft({ ...draft, price: Math.max(0, Number(e.target.value) || 0) })} /></label>
            <label>
              <span>類別</span>
              <SearchSelect value={draft.categoryId ?? ''} disabled={!cat.canManage} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value || null })}>
                <option value="">未分類</option>
                {cat.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </SearchSelect>
            </label>
            <div className="crs-field span2">
              <span>狀態</span>
              <div className="crs-chips">
                {([[true, '上架'], [false, '下架']] as const).map(([k, l]) => (
                  <button type="button" key={l} disabled={!cat.canManage} className={`press${draft.active === k ? ' on' : ''}`} onClick={() => setDraft({ ...draft, active: k })}>{l}</button>
                ))}
              </div>
            </div>
            {cat.canManage ? (
              <div className="crs-actions span2">
                <button type="button" className="press staff-action" onClick={() => setDraft(null)} disabled={busy}>取消</button>
                <button type="submit" className="press staff-action strong" disabled={busy || !draft.name.trim()}>{busy ? '儲存中…' : '儲存'}</button>
              </div>
            ) : <span className="staff-chip tone-past">你的角色沒有商品設定權限</span>}
          </form>
        )}
      </section>
    </div>
  );
}
