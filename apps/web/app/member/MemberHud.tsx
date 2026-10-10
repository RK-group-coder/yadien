'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Summary } from './api';
import { addDaysTo, dayOf, lastDayOfMonth, localDateOf, monthOf, weekdayLabel } from './format';
import { paidBadge } from './logic';
import { IconClass, IconClose, IconHourglass, IconTicket } from './icons';

/**
 * Home header as a game-style HUD: membership level badge + resource counters
 * (sessions left this month, credits), and a floating speech bubble for the nearest expiry.
 */
export interface MemberHudProps {
  summary: Summary | null;
  tz: string;
  today: string;
  tenantName: string;
}

interface Counter {
  key: string;
  icon: ReactNode;
  label: string;
  value: string;
  /** "/ 6" after the value */
  of?: string;
  /** expiry reminder for this counter */
  expires?: { date: string; text: string };
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function dueLabel(today: string, date: string) {
  const n = daysBetween(today, date);
  return n <= 0 ? '今天' : n === 1 ? '明天' : `${n} 天後`;
}

export default function MemberHud({ summary, tz, today, tenantName }: MemberHudProps) {
  const [bubbleKey, setBubbleKey] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  // the bubble floats over the content below, so it tucks itself away after a while
  useEffect(() => {
    if (dismissed) return;
    const t = setTimeout(() => setDismissed(true), 8000);
    return () => clearTimeout(t);
  }, [dismissed, bubbleKey]);

  const ms = summary?.memberships[0];
  const monthEnd = lastDayOfMonth(today);
  const counters: Counter[] = [];
  for (const q of ms?.quotas.slice(0, 2) ?? []) {
    const name = q.source === 'base' ? q.category.name : q.label;
    counters.push({
      key: `q:${q.source}:${q.categoryId}`,
      icon: <IconClass size={14} />,
      label: name,
      value: q.perMonth === null ? '∞' : String(q.remaining ?? 0),
      of: q.perMonth === null ? undefined : `/${q.perMonth}`,
      // unused sessions don't carry over to next month
      expires: q.perMonth !== null && (q.remaining ?? 0) > 0 ? { date: monthEnd, text: `${name}還剩 ${q.remaining} 堂，${md(monthEnd)} 歸零` } : undefined,
    });
  }
  for (const w of summary?.wallets ?? []) {
    const d = localDateOf(w.expiresAt, tz);
    counters.push({ key: `w:${w.id}`, icon: <IconTicket size={14} />, label: w.name, value: String(w.balance), expires: { date: d, text: `${w.name} ${w.balance} 點將於 ${md(d)} 到期` } });
  }

  // default bubble: the soonest expiry within 45 days
  const soonest = counters
    .filter((c) => c.expires && c.expires.date <= addDaysTo(today, 45))
    .sort((a, b) => a.expires!.date.localeCompare(b.expires!.date))[0];
  const active = counters.find((c) => c.key === bubbleKey) ?? soonest;
  const showBubble = !dismissed && !!active?.expires;
  const unpaid = ms && paidBadge(ms.paidThrough, today) === '本月待繳費';
  const level = ms?.planName ?? (summary?.wallets.length ? '點數會員' : summary ? '尚無方案' : '');

  return (
    <header className="home-header hud">
      <span className="hud-deco" aria-hidden="true"><span className="brand-mark hud-watermark" /></span>
      <div className="hud-top">
        <span className="brand-mark hud-logo" role="img" aria-label="Athens Fitness" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
          <span className="hud-brand">ATHENS FITNESS</span>
          <span className="serif" style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.2 }}>{tenantName}</span>
          {level && (
            <span className={`hud-tier${unpaid ? ' warn' : ''}`}>
              <span aria-hidden="true" className="hud-tier-gem" />
              {level}
              {unpaid && <b> · 本月待繳費</b>}
            </span>
          )}
        </div>
        <span className="hud-date" aria-label={`今天 ${monthOf(today)} 月 ${dayOf(today)} 日`}>
          <span className="serif">{dayOf(today)}</span>
          <span>{monthOf(today)}月 · {weekdayLabel(today).slice(1)}</span>
        </span>
      </div>

      <div className="hud-counters" aria-label="本月剩餘">
        {!summary && [0, 1, 2].map((i) => <span key={i} className="skeleton hud-counter" style={{ width: 96 }} />)}
        {summary && counters.length === 0 && <span className="hud-counter muted" style={{ padding: '0 14px', fontSize: 12 }}>目前沒有方案或點數，請洽櫃台</span>}
        {counters.map((c, i) => (
          <span key={c.key} className="hud-slot">
            <button
              className={`press hud-counter${active?.key === c.key && showBubble ? ' on' : ''}`}
              onClick={() => {
                setBubbleKey(c.key);
                setDismissed(active?.key === c.key ? !dismissed : false);
              }}
              aria-label={`${c.label} 剩 ${c.value === '∞' ? '不限' : c.value}${c.of ? ` / ${c.of.slice(1)}` : ''}${c.expires ? `，${c.expires.text}` : ''}`}
            >
              <span className="hud-gem">{c.icon}</span>
              <span className="hud-text">
                <span className="hud-label">{c.label}</span>
                <span className="hud-value serif">{c.value}{c.of && <small>{c.of}</small>}</span>
              </span>
            </button>
            {showBubble && active?.key === c.key && (
              <span key={active.key} role="status" className={`hud-bubble${i >= counters.length - 1 && i > 0 ? ' right' : ''}`}>
                <IconHourglass style={{ flex: '0 0 auto' }} />
                <span>
                  <b>{dueLabel(today, active.expires!.date)}</b> · {active.expires!.text}
                </span>
                <button className="press hud-bubble-close" onClick={() => setDismissed(true)} aria-label="關閉提醒"><IconClose /></button>
              </span>
            )}
          </span>
        ))}
      </div>
    </header>
  );
}
