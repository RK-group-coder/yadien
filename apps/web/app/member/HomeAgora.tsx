/**
 * Home background — "Agora": faint gold line art for the three values of the brand.
 *   智慧 wisdom   — a golden-ratio (φ) spiral that draws itself in, then turns very slowly;
 *                   and Athena's owl as a constellation whose stars twinkle and links fade in.
 *   力量 strength — a Doric temple front, columns rising from the stylobate.
 *   平衡 balance  — the temple's symmetry, with a slow sheen of light sweeping across it.
 * Pure SVG + CSS / SMIL, no JS animation loop. Still under prefers-reduced-motion.
 * (Replaces HomeGeo on the home screen; HomeGeo is kept and can be swapped back in MemberApp.)
 */

'use client';

import { useEffect, useRef, useState } from 'react';

const PHI = (1 + Math.sqrt(5)) / 2;

/** Golden spiral: quarter arcs through successively smaller squares of a φ rectangle. */
function goldenSpiral(x: number, y: number, h: number, turns = 9) {
  let w = h * PHI;
  const squares: [number, number, number][] = [];
  let d = '';
  for (let i = 0; i < turns; i++) {
    const dir = i % 4;
    if (dir === 0) {
      const s = h; // square on the left
      squares.push([x, y, s]);
      d += `${i ? 'L' : 'M'}${x} ${y + s} A${s} ${s} 0 0 1 ${x + s} ${y} `;
      x += s;
      w -= s;
    } else if (dir === 1) {
      const s = w; // on top
      squares.push([x, y, s]);
      d += `A${s} ${s} 0 0 1 ${x + s} ${y + s} `;
      y += s;
      h -= s;
    } else if (dir === 2) {
      const s = h; // on the right
      squares.push([x + w - s, y, s]);
      d += `A${s} ${s} 0 0 1 ${x + w - s} ${y + s} `;
      w -= s;
    } else {
      const s = w; // at the bottom
      squares.push([x, y + h - s, s]);
      d += `A${s} ${s} 0 0 1 ${x} ${y + h - s} `;
      h -= s;
    }
  }
  return { d: d.trim(), squares, end: [x, y] as [number, number] };
}

const SPIRAL_H = 150;
const SPIRAL = goldenSpiral(0, 0, SPIRAL_H);
// the spiral's eye (where it converges) is the turning point: run the construction far enough to land on it
const EYE = goldenSpiral(0, 0, SPIRAL_H, 40).end;

// Athena's owl, loosely: ear tufts, eyes, beak, body, feet
const STARS: [number, number, number][] = [
  [20, 0, 1.6], [70, 0, 1.6], // tufts
  [28, 26, 2.4], [62, 26, 2.4], // eyes
  [45, 40, 1.4], // beak
  [12, 70, 1.5], [78, 70, 1.5], // wings
  [45, 104, 1.8], // body
  [32, 124, 1.2], [58, 124, 1.2], // feet
];
const LINKS: [number, number][] = [[0, 2], [1, 3], [2, 4], [3, 4], [2, 5], [3, 6], [5, 7], [6, 7], [7, 8], [7, 9]];

const COLUMNS = 6;

/** Fit the temple band into the real gap between the last home card and the nav (insets, phone height, content all vary). */
function useTempleBand(root: React.RefObject<HTMLDivElement | null>) {
  const [band, setBand] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const list = document.querySelector('.home-entry-list');
      const nav = document.querySelector('.bottom-nav');
      if (!list || !nav) return setBand(null);
      const box = el.getBoundingClientRect();
      const top = list.getBoundingClientRect().bottom - box.top + 4;
      const height = Math.min(150, nav.getBoundingClientRect().top - box.top - 2 - top);
      setBand(height >= 40 ? { top: top + Math.max(0, nav.getBoundingClientRect().top - box.top - 2 - top - height), height } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const list = document.querySelector('.home-entry-list');
    if (list?.parentElement) ro.observe(list.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [root]);
  return band;
}

export default function HomeAgora() {
  const root = useRef<HTMLDivElement>(null);
  const band = useTempleBand(root);
  const colW = 14;
  const gap = (200 - COLUMNS * colW) / (COLUMNS - 1);
  return (
    <div className="home-agora" aria-hidden="true" ref={root}>
      <svg className="agora-svg agora-top" viewBox="0 0 390 560" preserveAspectRatio="xMidYMin meet">
        {/* 智慧 · golden spiral, upper right */}
        <g className="agora-spiral" transform={`translate(${390 - SPIRAL_H * PHI * 0.62} 250)`}>
          <g className="agora-spiral-turn" style={{ transformOrigin: `${EYE[0]}px ${EYE[1]}px` }}>
            {SPIRAL.squares.map(([sx, sy, s], i) => (
              <rect key={i} x={sx} y={sy} width={s} height={s} className="agora-golden-rect" style={{ animationDelay: `${0.3 + i * 0.18}s` }} />
            ))}
            <path d={SPIRAL.d} pathLength={1} className="agora-draw agora-spiral-path" />
          </g>
        </g>

      </svg>

      {/* bottom band, standing on the nav: sized to fit the gap under the last home card (hidden if there's no room) */}
      {band && (
      <svg className="agora-svg agora-bottom" viewBox="0 0 390 150" preserveAspectRatio="xMidYMax meet" style={{ top: band.top, height: band.height, bottom: 'auto' }}>
        <defs>
          <linearGradient id="agoraSheen" gradientUnits="userSpaceOnUse" x1="-140" y1="0" x2="0" y2="0">
            <stop offset="0" stopColor="currentColor" stopOpacity="0" />
            <stop offset=".5" stopColor="#E8CF9A" stopOpacity=".95" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            <animateTransform attributeName="gradientTransform" type="translate" values="0 0; 560 0; 560 0" keyTimes="0; .45; 1" dur="9s" repeatCount="indefinite" />
          </linearGradient>
        </defs>

        {/* 智慧 · Athena's owl constellation, in the night sky left of the pediment */}
        <g className="agora-owl" transform="translate(30 6) scale(.42)">
          {LINKS.map(([a, b], i) => (
            <line key={i} x1={STARS[a][0]} y1={STARS[a][1]} x2={STARS[b][0]} y2={STARS[b][1]} pathLength={1} className="agora-draw agora-link" style={{ animationDelay: `${1.2 + i * 0.35}s` }} />
          ))}
          {STARS.map(([sx, sy, r], i) => (
            <circle key={i} cx={sx} cy={sy} r={r * 1.6} className="agora-star" style={{ animationDelay: `${(i * 0.9) % 5.4}s` }} />
          ))}
        </g>
        {/* a few loose stars on the right, for balance */}
        {[[322, 14, 1.3], [352, 34, 1], [336, 52, 1.6], [366, 10, .9]].map(([sx, sy, r], i) => (
          <circle key={`s${i}`} cx={sx} cy={sy} r={r} className="agora-star" style={{ animationDelay: `${0.5 + i * 1.3}s` }} />
        ))}

        {/* 力量 · 平衡 · Doric temple front */}
        <g className="agora-temple" transform="translate(95 4)">
          <g stroke="url(#agoraSheen)" className="agora-sheen" fill="none">
            <path d="M-4 40 L100 0 L204 40 Z" />
            <path d="M-8 40 H208 M-8 50 H208" />
          </g>
          <path d="M-4 40 L100 0 L204 40 Z" pathLength={1} className="agora-draw agora-stone" style={{ animationDelay: '.6s' }} />
          <path d="M-8 40 H208 V50 H-8 Z M22 32 L100 7 L178 32" pathLength={1} className="agora-draw agora-stone" style={{ animationDelay: '.9s' }} />
          {Array.from({ length: COLUMNS }, (_, i) => {
            const cx = i * (colW + gap);
            return (
              <g key={i} className="agora-column" style={{ animationDelay: `${0.2 + Math.abs(i - (COLUMNS - 1) / 2) * 0.16}s` }}>
                <path d={`M${cx - 2} 50 H${cx + colW + 2} V54 H${cx - 2} Z`} className="agora-stone-line" />
                <path d={`M${cx + 1} 54 L${cx + 1.5} 120 H${cx + colW - 1.5} L${cx + colW - 1} 54`} className="agora-stone-line" />
                <path d={`M${cx + colW / 2} 57 V117`} className="agora-flute" />
              </g>
            );
          })}
          <path d="M-12 120 H212 M-18 126 H218 M-24 132 H224" className="agora-stone-line" />
        </g>
      </svg>
      )}
    </div>
  );
}
