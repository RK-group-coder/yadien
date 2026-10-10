'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Launch screen, played once each time the app opens: a gold Greek-key band draws in, a circle
 * (balance) closes around the Athens mark, the name tracks in, then three small Greek ideals —
 * ΔΥΝΑΜΙΣ (strength) · ΣΟΦΙΑ (wisdom) · ΙΣΟΡΡΟΠΙΑ (balance). Tap anywhere to skip.
 * A loading bar spelled ΛΟΑΔΙΝΓ ("loading" in Greek letters) works toward ~90% in uneven bursts
 * while the intro plays, and only completes once the app's data (`ready`) has arrived.
 * Timing lives in globals.css (.splash-*); this decides when to leave and drives the bar.
 */
const SHOW_MS = 4200; // earliest exit (the last ideal finishes rising at ~3.7s)
const MAX_WAIT_MS = 12000; // leave anyway if the data is very slow — the app shows its own skeletons
const LEAVE_MS = 2300; // exit length (matches .splash.leave: 0.3s delay + 2s fade)
const REDUCED_SHOW_MS = 1600;

const IDEALS = ['ΔΥΝΑΜΙΣ', 'ΣΟΦΙΑ', 'ΙΣΟΡΡΟΠΙΑ']; // strength · wisdom · balance
const LOADING = 'ΛΟΑΔΙΝΓ'; // L-O-A-D-I-N-G in Greek capitals

function Meander({ className }: { className: string }) {
  return (
    <svg className={`splash-meander ${className}`} viewBox="0 0 240 18" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <pattern id={`key-${className}`} width="20" height="18" patternUnits="userSpaceOnUse">
          <path d="M0 14.5 H4 V3.5 H16 V11.5 H8 V7.5 H12 M16 14.5 H20" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </pattern>
      </defs>
      <line x1="0" y1="0.6" x2="240" y2="0.6" stroke="currentColor" strokeWidth="0.8" />
      <rect x="0" y="0" width="240" height="18" fill={`url(#key-${className})`} />
      <line x1="0" y1="17.4" x2="240" y2="17.4" stroke="currentColor" strokeWidth="0.8" />
    </svg>
  );
}

export default function Splash({ ready }: { ready: boolean }) {
  const [phase, setPhase] = useState<'show' | 'leave' | 'gone'>('show');
  const root = useRef<HTMLDivElement>(null);
  const readyRef = useRef(ready);
  readyRef.current = ready;

  // loading bar: moves in uneven bursts with random little stalls (like a real load) up to ~90% over
  // the intro, then runs to 100% once the data is in; leaving follows
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const minShow = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? REDUCED_SHOW_MS : SHOW_MS;
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const start = performance.now();
    let last = start;
    let p = 0;
    let goal = rand(0.08, 0.18);
    let rate = rand(0.05, 0.12);
    let holdUntil = -1; // -1 = moving
    let raf = 0;
    const tick = (now: number) => {
      const t = now - start;
      const k = Math.min(3, (now - last) / 16.7); // frame-rate independent
      last = now;
      if (readyRef.current && t >= minShow * 0.8) {
        goal = 1;
        rate = 0.09;
        holdUntil = -1;
      } else if (holdUntil >= 0 && now >= holdUntil) {
        // stall over: next burst, but never run far ahead of the intro's clock
        const pace = Math.min(0.92, (t / minShow) * 1.05 + 0.12);
        goal = Math.min(pace, goal + rand(0.05, 0.2));
        rate = rand(0.04, 0.14);
        holdUntil = -1;
      }
      if (holdUntil < 0) {
        p += (goal - p) * rate * k;
        if (goal < 1 && goal - p < 0.003) {
          p = goal;
          holdUntil = now + (Math.random() < 0.2 ? rand(650, 950) : rand(120, 480)); // now and then a longer pause
        }
      }
      el.style.setProperty('--p', p.toFixed(4));
      if ((p > 0.995 && t >= minShow) || t >= MAX_WAIT_MS) {
        el.style.setProperty('--p', '1');
        setPhase((ph) => (ph === 'show' ? 'leave' : ph));
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (phase !== 'leave') return;
    // the screen underneath settles in as the splash dissolves (Web Animations, so the screen's own CSS entrance isn't restarted)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      root.current?.closest('.app')?.querySelector(':scope > .screen')?.animate(
        [{ opacity: 0, transform: 'scale(1.03)' }, { opacity: 1, transform: 'none' }],
        { duration: 2200, delay: 300, easing: 'cubic-bezier(.45, 0, .25, 1)', fill: 'backwards' },
      );
    const t = window.setTimeout(() => setPhase('gone'), LEAVE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === 'gone') return null;
  return (
    <div ref={root} className={`splash${phase === 'leave' ? ' leave' : ''}`} aria-hidden="true" onClick={() => setPhase('leave')}>
      <Meander className="top" />
      <div className="splash-center">
        <div className="splash-emblem">
          <svg className="splash-ring" viewBox="0 0 200 200" aria-hidden="true">
            <circle cx="100" cy="100" r="96" pathLength="1" />
            <circle className="inner" cx="100" cy="100" r="88" pathLength="1" />
          </svg>
          <span className="splash-logo" />
        </div>
        <span className="splash-name">ATHENS FITNESS</span>
        <span className="splash-zh">
          <i aria-hidden="true" />
          雅典健身
          <i aria-hidden="true" />
        </span>
        <div className="splash-ideals">
          {IDEALS.map((gr, i) => (
            <span key={gr} className="splash-ideal" style={{ animationDelay: `${2.25 + i * 0.22}s` }}>
              {gr}
            </span>
          ))}
        </div>
      </div>
      <div className="splash-loading">
        <span className="splash-loading-word">
          {[...LOADING].map((ch, i) => (
            <span key={i} style={{ ['--i' as string]: i }}>{ch}</span>
          ))}
        </span>
        <span className="splash-bar"><span /></span>
      </div>
      <Meander className="bottom" />
    </div>
  );
}
