'use client';

import type { ReactNode } from 'react';
import type { Summary } from './api';
import { lastDayOfMonth, localDateOf } from './format';
import { IconClass, IconTicket } from './icons';

/**
 * Home header as a game-style HUD: resource counters (sessions left this month, credits).
 * Expiry details are read out to screen readers with each counter; there is no on-screen bubble.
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
  /** expiry reminder for this counter (screen-reader text) */
  expires?: { date: string; text: string };
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export default function MemberHud({ summary, tz, today, tenantName }: MemberHudProps) {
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


  return (
    <header className="home-header hud">
      <span className="hud-deco" aria-hidden="true"><span className="brand-mark hud-watermark" /></span>
      <div className="hud-top">
        <span className="brand-mark hud-logo" role="img" aria-label="Athens Fitness" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 }}>
          <span className="hud-brand">ATHENS FITNESS</span>
          <span className="serif" style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.2 }}>{tenantName}</span>
        </div>
      </div>

      <div className="hud-counters" aria-label="本月剩餘">
        {!summary && [0, 1, 2].map((i) => <span key={i} className="skeleton hud-counter" style={{ width: 96 }} />)}
        {summary && counters.length === 0 && <span className="hud-counter muted" style={{ padding: '0 14px', fontSize: 12 }}>目前沒有方案或點數，請洽櫃台</span>}
        {counters.map((c) => (
          <span key={c.key} className="hud-slot">
            <span className="hud-counter">
              <span className="hud-gem" aria-hidden="true">{c.icon}</span>
              <span className="hud-text">
                <span className="hud-label">{c.label}</span>
                <span className="hud-value serif">{c.value}{c.of && <small>{c.of}</small>}</span>
                {c.expires && <span className="sr-only">，{c.expires.text}</span>}
              </span>
            </span>
          </span>
        ))}
      </div>
    </header>
  );
}
