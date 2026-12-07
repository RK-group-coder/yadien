'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, type Api, type FoodOrder, type Menu, type MenuItem, type MyOrders, type PlaceOrder } from './api';
import { errorMessage } from './errors';
import { addDaysTo, fmtDate, fmtShort, localDateOf, localTimeOf, money, slotPeriod } from './format';
import { uuid } from './logic';
import { BackBtn } from './ui';
import { IconArrow, IconBowl, IconCheck, IconCoffee, IconMinus, IconPin, IconPlus, IconReceipt, IconShake, IconTicket } from './icons';

/** 館內點餐 — pre-order (預約取餐): pick items, pick a pickup slot, pay at the counter on pickup. */
export interface CafeAppProps {
  api: Api;
  tz: string;
  branchName: string;
  isDark: boolean;
  onExit: () => void;
  /** tells the shell whether to show the bottom nav: on the menu and my-orders, not mid-checkout */
  onNavVisible: (visible: boolean) => void;
  flash: (msg: string, error?: boolean) => void;
}

type CafeScreen = 'menu' | 'checkout' | 'ordered' | 'orders';
const NAV_SPACE = 84; // room kept for the app's bottom nav (76px tall, 14px off the bottom) on the menu and my-orders — plus the safe area (--sab)

const MAX_QTY = 20; // per item, same as the API
const NOTE_MAX = 100;
const STATUS_LABEL: Record<FoodOrder['status'], string> = { PLACED: '等待製作', READY: '可取餐', PICKED_UP: '已取餐', CANCELLED: '已取消' };
const RELOAD_MENU_ON = ['INVALID_PICKUP_TIME', 'MENU_ITEM_SOLD_OUT', 'MENU_ITEM_NOT_FOUND'];

export default function CafeApp({ api, tz, branchName, isDark, onExit, onNavVisible, flash }: CafeAppProps) {
  // ---------- navigation ----------
  const [screen, setScreen] = useState<CafeScreen>('menu');
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [history, setHistory] = useState<CafeScreen[]>([]);
  const [screenKey, setScreenKey] = useState(0);
  function jump(next: CafeScreen, d: 'fwd' | 'back', hist: CafeScreen[]) {
    setHistory(hist);
    setScreen(next);
    setDir(d);
    setScreenKey((k) => k + 1);
  }
  const go = (next: CafeScreen) => jump(next, 'fwd', [...history, screen]);
  function back() {
    if (!history.length) return onExit();
    const h = [...history];
    jump(h.pop()!, 'back', h);
  }

  // ---------- data ----------
  const [menu, setMenu] = useState<Menu | null>(null);
  const [menuError, setMenuError] = useState(false);
  const [orders, setOrders] = useState<MyOrders | null>(null);

  const loadMenu = useCallback(async () => {
    try {
      setMenu(await api.menu());
      setMenuError(false);
    } catch (e) {
      setMenuError(true);
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  const loadOrders = useCallback(async () => {
    try {
      setOrders(await api.orders());
    } catch (e) {
      setOrders((prev) => prev ?? { upcoming: [], history: [] });
      flash(errorMessage(e), true);
    }
  }, [api, flash]);
  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);
  useEffect(() => {
    if (screen === 'menu' || screen === 'orders') void loadOrders();
  }, [screen, loadOrders]);
  useEffect(() => onNavVisible(screen === 'menu' || screen === 'orders'), [screen, onNavVisible]);

  // ---------- cart ----------
  const [section, setSection] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [pickupAt, setPickupAt] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastOrder, setLastOrder] = useState<FoodOrder | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  // One key per order intent: a retry after a network failure reuses it so the order is placed at most once.
  const idem = useRef<{ sig: string; key: string } | null>(null);

  const itemById = useMemo(() => new Map((menu?.items ?? []).map((i) => [i.id, i])), [menu]);
  const lines = Object.entries(cart)
    .filter(([id, q]) => q > 0 && itemById.has(id))
    .map(([id, qty]) => ({ item: itemById.get(id)!, qty }));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = lines.reduce((s, l) => s + Number(l.item.price) * l.qty, 0);
  const setQty = (id: string, q: number) =>
    setCart((c) => {
      const next = { ...c };
      if (q <= 0) delete next[id];
      else next[id] = Math.min(q, MAX_QTY);
      return next;
    });

  // A fresh menu may drop sold-out items from the cart or invalidate the chosen slot.
  useEffect(() => {
    if (!menu) return;
    const ok = new Set(menu.items.filter((i) => i.available).map((i) => i.id));
    const dropped = Object.keys(cart).filter((id) => !ok.has(id));
    if (dropped.length) {
      setCart((c) => Object.fromEntries(Object.entries(c).filter(([id]) => ok.has(id))));
      flash('有品項已售完或下架，已從購物車移除', true);
    }
    if (pickupAt && !menu.pickup.slots.includes(pickupAt)) setPickupAt(null);
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = localDateOf(new Date(), tz);
  const dayLabel = (d: string) => (d === today ? '今天' : d === addDaysTo(today, 1) ? '明天' : fmtShort(d));
  const whenLabel = (at: string) => {
    const d = localDateOf(at, tz);
    return `${d === today ? '' : `${dayLabel(d)} `}${localTimeOf(at, tz)}`;
  };

  function toCheckout() {
    if (!pickupAt && menu?.pickup.slots[0]) setPickupAt(menu.pickup.slots[0]);
    go('checkout');
    void loadMenu(); // slots move with the clock
  }

  async function place() {
    if (busy || !pickupAt || lines.length === 0) return;
    const body: PlaceOrder = { pickupAt, items: lines.map((l) => ({ menuItemId: l.item.id, qty: l.qty })), ...(note.trim() ? { note: note.trim() } : {}) };
    const sig = JSON.stringify(body);
    if (idem.current?.sig !== sig) idem.current = { sig, key: uuid() };
    setBusy(true);
    try {
      const o = await api.placeOrder(body, idem.current.key);
      idem.current = null;
      setLastOrder(o);
      setCart({});
      setNote('');
      setPickupAt(null);
      jump('ordered', 'fwd', []);
      void loadOrders();
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'NETWORK')) idem.current = null;
      flash(errorMessage(e), true);
      if (e instanceof ApiError && RELOAD_MENU_ON.includes(e.code)) void loadMenu();
    } finally {
      setBusy(false);
    }
  }

  async function doCancel() {
    const o = orders?.upcoming.find((x) => x.id === cancelId);
    if (!o || cancelBusy) return;
    setCancelBusy(true);
    try {
      await api.cancelOrder(o.id);
      flash('已取消訂單');
    } catch (e) {
      flash(errorMessage(e), true);
    } finally {
      setCancelId(null);
      setCancelBusy(false);
      void loadOrders();
    }
  }

  const cls = `screen${dir === 'back' ? ' back' : ''}`;
  return (
    <>
      {screen === 'menu' && renderMenu()}
      {screen === 'checkout' && renderCheckout()}
      {screen === 'ordered' && renderOrdered()}
      {screen === 'orders' && renderOrders()}
      {cancelId && renderCancelSheet()}
    </>
  );

  // ---------- menu ----------
  function renderMenu() {
    const sections = [...new Set((menu?.items ?? []).map((i) => i.section))];
    const cur = section && sections.includes(section) ? section : sections[0];
    const items = (menu?.items ?? []).filter((i) => i.section === cur);
    const first = menu?.pickup.slots[0];
    const pending = orders?.upcoming.length ?? 0;
    return (
      <div key={screenKey} className={`${cls} cafe-menu-screen`}>
        <div className="topbar" style={{ padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>館內點餐</span>
          <span style={{ width: 48 }} aria-hidden="true" />
        </div>
        <div className="scroll cafe-menu-content" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: `0 0 calc(${(count ? 168 : 96) + NAV_SPACE}px + var(--sab))` }}>
          <section aria-label="預約取餐說明" className="cafe-hero">
            <span aria-hidden="true" className="cafe-hero-icon"><IconShake size={96} /></span>
            <span style={{ fontSize: 12, letterSpacing: '.2em', opacity: 0.75 }}>PRE-ORDER · PICK UP</span>
            <span className="serif" style={{ fontSize: 20, fontWeight: 700 }}>預約取餐</span>
            <span style={{ fontSize: 13, lineHeight: 1.55, opacity: 0.85 }}>
              {first ? `最快 ${whenLabel(first)} 可取 · ` : ''}到櫃台取餐時付款
            </span>
          </section>

          {sections.length > 1 && (
            <div className="hscroll cafe-section-tabs" role="tablist" aria-label="菜單分類" style={{ display: 'flex', gap: 8, padding: '0 20px', flex: '0 0 auto' }}>
              {sections.map((s) => (
                <button key={s} role="tab" aria-selected={s === cur} className={`press chip${s === cur ? ' chip-on' : ''}`} onClick={() => setSection(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}

          {menu === null && !menuError && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '0 20px' }} aria-label="讀取菜單中">
              {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 88, borderRadius: i === 0 ? '24px 24px 8px 8px' : i === 2 ? '8px 8px 24px 24px' : 8 }} />)}
            </div>
          )}
          {menuError && menu === null && (
            <div className="empty" style={{ margin: '12px 20px' }}>
              <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>讀取菜單失敗</span>
              <button className="press" onClick={() => void loadMenu()} style={{ height: 44, padding: '0 20px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>再試一次</button>
            </div>
          )}
          {menu && menu.items.length === 0 && (
            <div className="empty" style={{ margin: '12px 20px' }}>
              <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>這個分館還沒有開放點餐</span>
            </div>
          )}

          <div key={cur} className="stagger menu-list" style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '0 20px' }}>
            {items.map((item, i) => (
              <MenuRow
                key={item.id}
                item={item}
                qty={cart[item.id] ?? 0}
                onQty={(q) => setQty(item.id, q)}
                radius={items.length === 1 ? '24px' : i === 0 ? '24px 24px 8px 8px' : i === items.length - 1 ? '8px 8px 24px 24px' : '8px'}
              />
            ))}
          </div>
        </div>

        {/* 我的訂單 stays put at the very bottom; the checkout button slides up above it once the cart has items. */}
        <div className="cart-bar cafe-bottom" style={{ bottom: `calc(${NAV_SPACE}px + var(--sab))` }}>
          {count > 0 && (
            <button className="press primary-btn sheet" onClick={toCheckout} style={{ width: '100%', justifyContent: 'space-between', padding: '0 22px 0 26px' }}>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontWeight: 700 }}>{count} 件</span>
                <span style={{ fontSize: 15, opacity: 0.85 }}>{money(total)}</span>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>選擇取餐時間 <IconArrow /></span>
            </button>
          )}
          <button className="press orders-bar-btn" onClick={() => go('orders')} aria-label={pending ? `我的訂單，${pending} 筆待取餐` : '我的訂單'}>
            <IconReceipt />
            <span>我的訂單</span>
            {pending > 0 && <span aria-hidden="true" className="orders-bar-count">{pending} 筆待取餐</span>}
          </button>
        </div>
      </div>
    );
  }

  // ---------- checkout ----------
  function renderCheckout() {
    const byDay = new Map<string, string[]>();
    for (const s of menu?.pickup.slots ?? []) {
      const d = localDateOf(s, tz);
      byDay.set(d, [...(byDay.get(d) ?? []), s]);
    }
    const days = [...byDay.keys()];
    const selDay = pickupAt ? localDateOf(pickupAt, tz) : days[0];
    const daySlots = byDay.get(selDay) ?? [];
    const periods = ['早上', '中午', '晚上'] as const;
    const canPlace = !busy && !!pickupAt && lines.length > 0;
    return (
      <div key={screenKey} className={`${cls} checkout-screen`}>
        <div className="topbar" style={{ padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>確認訂單</span>
          <span style={{ width: 48 }} aria-hidden="true" />
        </div>
        <div className="scroll stagger checkout-content" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '0 20px 16px' }}>
          {lines.length === 0 ? (
            <div className="empty">
              <span className="serif" style={{ fontSize: 18, fontWeight: 700 }}>購物車是空的</span>
              <button className="press" onClick={back} style={{ height: 44, padding: '0 20px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>回菜單</button>
            </div>
          ) : (
            <section className="checkout-items" aria-label="餐點" style={{ borderRadius: 24, background: 'var(--card)', padding: '6px 0' }}>
              {lines.map((l) => (
                <div key={l.item.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px 8px 18px' }}>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <span style={{ fontSize: 15, fontWeight: 500 }}>{l.item.name}</span>
                    <span className="muted" style={{ fontSize: 12 }}>{money(Number(l.item.price) * l.qty)}</span>
                  </span>
                  <Stepper name={l.item.name} qty={l.qty} onChange={(q) => setQty(l.item.id, q)} />
                </div>
              ))}
            </section>
          )}

          <section className="pickup-time-picker" aria-labelledby="pickup-title" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '0 4px' }}>
              <h2 id="pickup-title" className="serif" style={{ fontSize: 18, fontWeight: 700 }}>取餐時間</h2>
              <span className="muted" style={{ fontSize: 12 }}>餐點約需 {menu?.pickup.prepMinutes ?? 15} 分鐘製作</span>
            </div>
            {days.length > 1 && (
              <div role="tablist" aria-label="取餐日期" style={{ display: 'flex', gap: 8 }}>
                {days.map((d) => (
                  <button key={d} role="tab" aria-selected={d === selDay} className={`press chip${d === selDay ? ' chip-on' : ''}`} onClick={() => setPickupAt(byDay.get(d)![0])}>
                    {dayLabel(d)} · {fmtShort(d)}
                  </button>
                ))}
              </div>
            )}
            {menu && days.length === 0 && <p className="muted" style={{ margin: '4px', fontSize: 14 }}>目前沒有可預約的取餐時段。</p>}
            {periods.map((p) => {
              const ss = daySlots.filter((s) => slotPeriod(localTimeOf(s, tz)) === p);
              if (!ss.length) return null;
              return (
                <div key={p} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span className="muted" style={{ fontSize: 12, letterSpacing: '.14em', padding: '0 4px' }}>{p}</span>
                  <div className="time-grid">
                    {ss.map((s) => {
                      const on = s === pickupAt;
                      return (
                        <button key={s} className={`press time-chip${on ? ' chip-on' : ''}`} aria-pressed={on} onClick={() => setPickupAt(s)}>
                          {localTimeOf(s, tz)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          <label className="order-note" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            <span className="serif" style={{ fontSize: 18, fontWeight: 700, padding: '0 4px' }}>備註</span>
            <input
              type="text"
              maxLength={NOTE_MAX}
              placeholder="例如：少冰、不加糖"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              style={{ height: 48, padding: '0 18px', borderRadius: 999, border: '1px solid var(--line)', background: 'var(--bg)', outline: 'none', fontSize: 15 }}
            />
          </label>

          <div className="checkout-info" style={{ borderRadius: 24, background: 'var(--card)', marginTop: 4 }}>
            <Row icon={<IconPin />} label="取餐" value={branchName} sub="到櫃台報取餐號碼" />
            <Row icon={<IconTicket />} label="付款" value="取餐時於櫃台付款" last />
          </div>
        </div>
        <div className="checkout-submit" style={{ padding: '12px 20px calc(26px + var(--sab))', background: 'var(--bg)', borderTop: '1px solid var(--lineSoft)', flex: '0 0 auto' }}>
          <button className="press primary-btn" disabled={!canPlace} onClick={() => void place()} style={{ width: '100%' }}>
            {busy ? '送出中…' : !pickupAt ? '先選擇取餐時間' : `確認下單 · ${money(total)}`}
          </button>
        </div>
      </div>
    );
  }

  // ---------- done ----------
  function renderOrdered() {
    const o = lastOrder;
    const d = o ? localDateOf(o.pickupAt, tz) : null;
    return (
      <div key={screenKey} className="screen order-done-screen" style={{ alignItems: 'center', justifyContent: 'center', padding: '0 28px', gap: 14, textAlign: 'center' }}>
        <div className="check-ring" style={{ width: 96, height: 96, borderRadius: '50%', background: 'var(--accent)', color: 'var(--onAccent)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 12px var(--soft)' }}>
          <IconCheck />
        </div>
        <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', marginTop: 14, width: '100%' }}>
          <h1 className="serif" style={{ fontSize: 28, fontWeight: 700 }}>下單成功</h1>
          {o && d && (
            <>
              <div className="pickup-code" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '14px 32px', borderRadius: 24, background: 'var(--card)' }}>
                <span className="muted" style={{ fontSize: 12, letterSpacing: '.2em' }}>取餐號碼</span>
                <span className="serif" style={{ fontSize: 44, fontWeight: 700, letterSpacing: '.16em', lineHeight: 1.15, paddingLeft: '.16em' }}>{o.pickupCode}</span>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>
                {fmtDate(d)} {localTimeOf(o.pickupAt, tz)}，到{o.branch.name}櫃台取餐，付款 {money(o.total)}。
              </p>
              <span style={{ fontSize: 13, padding: '6px 14px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)' }}>{itemsSummary(o)}</span>
            </>
          )}
          <div style={{ display: 'flex', gap: 3, width: '100%', marginTop: 18 }}>
            <button className="press" onClick={() => jump('orders', 'fwd', [])} style={{ flex: 1, height: 56, borderRadius: '999px 8px 8px 999px', background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>我的訂單</button>
            <button className="press" onClick={onExit} style={{ flex: 1, height: 56, borderRadius: '8px 999px 999px 8px', background: 'var(--accent)', color: 'var(--onAccent)', fontWeight: 500 }}>回首頁</button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- my orders ----------
  function renderOrders() {
    const up = orders?.upcoming ?? [];
    const hist = orders?.history ?? [];
    const histLabel = (o: FoodOrder) => (o.status === 'PLACED' || o.status === 'READY' ? '逾時未取' : STATUS_LABEL[o.status]);
    return (
      <div key={screenKey} className={`${cls} my-orders-screen`}>
        <div className="topbar" style={{ justifyContent: 'flex-start', gap: 12, padding: '0 20px' }}>
          <BackBtn onClick={back} />
          <h1 className="serif" style={{ fontSize: 22, fontWeight: 700 }}>我的訂單</h1>
        </div>
        <div className="scroll stagger my-orders-list" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: `6px 20px calc(${40 + NAV_SPACE}px + var(--sab))` }}>
          {orders === null && [0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 128, borderRadius: 24 }} />)}
          {up.map((o) => (
            <div key={o.id} className="order-card" style={{ padding: '16px 18px 14px', borderRadius: 24, background: 'var(--card)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <span style={{ width: 64, height: 60, borderRadius: 16, background: o.status === 'READY' ? 'var(--accent)' : 'var(--soft)', color: o.status === 'READY' ? 'var(--onAccent)' : 'var(--accentDeep)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}>
                  <span style={{ fontSize: 10, letterSpacing: '.1em' }}>取餐號</span>
                  <span className="serif" style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.15 }}>{o.pickupCode}</span>
                </span>
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                  <span style={{ fontSize: 16, fontWeight: 700 }}>{dayLabel(localDateOf(o.pickupAt, tz))} {localTimeOf(o.pickupAt, tz)} 取餐</span>
                  <span className="muted clamp2" style={{ fontSize: 13, lineHeight: 1.5 }}>{itemsSummary(o)}{o.note ? ` · ${o.note}` : ''}</span>
                </span>
                <span style={{ fontSize: 12, padding: '4px 10px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', whiteSpace: 'nowrap', alignSelf: 'flex-start' }}>{STATUS_LABEL[o.status]}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  {money(o.total)} · 櫃台付款{o.cancellable ? '' : o.status === 'PLACED' ? ' · 製作中，無法取消' : ''}
                </span>
                {o.status === 'PLACED' && (
                  <button className="press" onClick={() => setCancelId(o.id)} disabled={!o.cancellable} style={{ height: 38, padding: '0 16px', borderRadius: 999, border: '1px solid var(--line)', fontSize: 14, whiteSpace: 'nowrap', opacity: o.cancellable ? 1 : 0.4 }}>
                    取消訂單
                  </button>
                )}
              </div>
            </div>
          ))}
          {orders !== null && up.length === 0 && (
            <div className="empty" style={{ marginTop: 24 }}>
              <span style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--soft)', color: 'var(--accentDeep)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IconCoffee /></span>
              <span className="serif" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>沒有待取餐的訂單</span>
              <span className="muted" style={{ fontSize: 14 }}>練完來杯木瓜蛋白飲吧。</span>
              <button className="press" onClick={() => jump('menu', 'back', [])} style={{ marginTop: 8, height: 48, padding: '0 24px', borderRadius: 999, background: 'var(--accent)', color: 'var(--onAccent)', fontWeight: 500 }}>去點餐</button>
            </div>
          )}
          {hist.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 14 }}>
              <h2 className="muted" style={{ fontSize: 13, letterSpacing: '.14em', fontWeight: 500, margin: '0 4px 8px' }}>歷史紀錄</h2>
              {hist.map((o, i) => {
                const r = hist.length === 1 ? '24px' : i === 0 ? '24px 24px 8px 8px' : i === hist.length - 1 ? '8px 8px 24px 24px' : '8px';
                const d = localDateOf(o.pickupAt, tz);
                return (
                  <div key={o.id} className="order-history-row" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: r, background: 'var(--card)' }}>
                    <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{itemsSummary(o)}</span>
                      <span className="muted" style={{ fontSize: 12 }}>{fmtShort(d)} {localTimeOf(o.pickupAt, tz)} · {money(o.total)}</span>
                    </span>
                    <span style={{ fontSize: 12, padding: '4px 10px', borderRadius: 999, background: 'var(--soft)', color: 'var(--accentDeep)', whiteSpace: 'nowrap' }}>{histLabel(o)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderCancelSheet() {
    const o = orders?.upcoming.find((x) => x.id === cancelId);
    if (!o) return null;
    return (
      <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && !cancelBusy && setCancelId(null)}>
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="order-cancel-title" style={{ width: '100%', padding: '26px 22px calc(30px + var(--sab))', borderRadius: '28px 28px 0 0', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span id="order-cancel-title" className="serif" style={{ fontSize: 22, fontWeight: 700 }}>確定要取消這筆訂單？</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
            {whenLabel(o.pickupAt)} 取餐 · {itemsSummary(o)}。尚未付款，取消後不會收費。
          </span>
          <div style={{ display: 'flex', gap: 3, marginTop: 10 }}>
            <button className="press" autoFocus onClick={() => setCancelId(null)} disabled={cancelBusy} style={{ flex: 1, height: 56, borderRadius: '999px 8px 8px 999px', background: 'var(--soft)', color: 'var(--accentDeep)', fontWeight: 500 }}>保留</button>
            <button className="press" onClick={() => void doCancel()} disabled={cancelBusy} style={{ flex: 1, height: 56, borderRadius: '8px 999px 999px 8px', background: 'var(--danger)', color: isDark ? '#40250F' : '#FFFFFF', fontWeight: 500 }}>
              {cancelBusy ? '取消中…' : '確定取消'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function itemsSummary(o: FoodOrder) {
  return o.items.map((i) => `${i.name} ×${i.qty}`).join('、');
}

function sectionIcon(section: string) {
  if (section.includes('蛋白')) return <IconShake />;
  if (section.includes('食') || section.includes('餐')) return <IconBowl />;
  return <IconCoffee />;
}

function MenuRow({ item, qty, onQty, radius }: { item: MenuItem; qty: number; onQty: (q: number) => void; radius: string }) {
  return (
    <div className="menu-row" style={{ borderRadius: radius, opacity: item.available ? 1 : 0.5 }}>
      <span className="menu-tile" aria-hidden="true">
        {item.imageUrl ? <img src={item.imageUrl} alt="" className="avatar-img" /> : sectionIcon(item.section)}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>{item.name}</span>
        {item.description && <span className="muted clamp2" style={{ fontSize: 12, lineHeight: 1.5 }}>{item.description}</span>}
        <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--accentDeep)', marginTop: 2 }}>{money(item.price)}</span>
      </span>
      {!item.available ? (
        <span className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>今日售完</span>
      ) : qty > 0 ? (
        <Stepper name={item.name} qty={qty} onChange={onQty} />
      ) : (
        <button className="press add-btn" onClick={() => onQty(1)} aria-label={`加入 ${item.name}`}>
          <IconPlus />
        </button>
      )}
    </div>
  );
}

function Stepper({ name, qty, onChange }: { name: string; qty: number; onChange: (q: number) => void }) {
  return (
    <span className="stepper" role="group" aria-label={`${name} 數量 ${qty}`}>
      <button className="press" onClick={() => onChange(qty - 1)} aria-label={qty === 1 ? `移除 ${name}` : `減少 ${name}`}><IconMinus /></button>
      <span aria-hidden="true" style={{ minWidth: 18, textAlign: 'center', fontWeight: 700, fontSize: 15 }}>{qty}</span>
      <button className="press" onClick={() => onChange(qty + 1)} disabled={qty >= MAX_QTY} aria-label={`增加 ${name}`} style={{ opacity: qty >= MAX_QTY ? 0.35 : 1 }}><IconPlus /></button>
    </span>
  );
}

function Row({ icon, label, value, sub, last }: { icon: ReactNode; label: string; value: string; sub?: string; last?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px', borderBottom: last ? 'none' : '1px solid var(--lineSoft)' }}>
      <span style={{ color: 'var(--accentDeep)', display: 'flex', flex: '0 0 auto' }}>{icon}</span>
      <span className="muted" style={{ fontSize: 14, width: 40, flex: '0 0 auto' }}>{label}</span>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ fontSize: 15, fontWeight: 500 }}>{value}</span>
        {sub && <span className="muted" style={{ fontSize: 12 }}>{sub}</span>}
      </span>
    </div>
  );
}
