'use client';

import { memo, useEffect, useId, useRef, useState } from 'react';

/** A short arrival ritual: light, engraved mark, ivory fill, then the member space. */
const SHOW_MS = 2800;
const MAX_WAIT_MS = 12000; // leave anyway if the data is very slow — the app shows its own skeletons
const LEAVE_MS = 650; // Keep in sync with splashOut in globals.css.
const REDUCED_SHOW_MS = 300;
const REDUCED_LEAVE_MS = 160;

const IDEALS = ['ΔΥΝΑΜΙΣ', 'ΣΟΦΙΑ', 'ΙΣΟΡΡΟΠΙΑ']; // strength · wisdom · balance

function Meander({ className }: { className: string }) {
  const bandId = useId();
  return (
    <svg className={`splash-meander ${className}`} height="18" aria-hidden="true">
      <defs>
        <pattern id={`${bandId}-pattern`} width="20" height="18" patternUnits="userSpaceOnUse">
          <path d="M0 14.5 H4 V3.5 H16 V11.5 H8 V7.5 H12 M16 14.5 H20" fill="none" stroke="currentColor" strokeWidth="1.1" />
        </pattern>
        <g id={`${bandId}-motif`}>
          <line x1="0" y1="0.6" x2="100%" y2="0.6" stroke="currentColor" strokeWidth="0.8" />
          <rect x="0" y="0" width="100%" height="18" fill={`url(#${bandId}-pattern)`} />
          <line x1="0" y1="17.4" x2="100%" y2="17.4" stroke="currentColor" strokeWidth="0.8" />
        </g>
        <mask id={`${bandId}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="18" style={{ maskType: 'alpha' }}>
          <use href={`#${bandId}-motif`} />
        </mask>
        <linearGradient id={`${bandId}-light`}>
          <stop stopColor="#FFF8EB" stopOpacity="0" />
          <stop offset=".5" stopColor="#FFF8EB" />
          <stop offset="1" stopColor="#FFF8EB" stopOpacity="0" />
        </linearGradient>
      </defs>
      <use className="splash-band-base" href={`#${bandId}-motif`} />
      {/* The highlight is clipped to the engraving, never a solid bar over its background. */}
      <g mask={`url(#${bandId}-mask)`}>
        <rect className="splash-band-sheen" x="-35%" y="0" width="35%" height="18" fill={`url(#${bandId}-light)`} />
      </g>
    </svg>
  );
}

function Splash({ ready, preview = false }: { ready: boolean; preview?: boolean }) {
  const markId = useId();
  const [phase, setPhase] = useState<'show' | 'leave' | 'gone'>('show');
  const startedAt = useRef<number | null>(null);

  // CSS owns every visual frame. Only readiness/deadline changes need JavaScript.
  // Keep the original start time when readiness changes (or Strict Mode replays effects).
  useEffect(() => {
    if (phase !== 'show' || preview) return;
    startedAt.current ??= performance.now();
    const elapsed = performance.now() - startedAt.current;
    const minShow = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? REDUCED_SHOW_MS : SHOW_MS;
    const finish = ready ? window.setTimeout(() => setPhase('leave'), Math.max(0, minShow - elapsed)) : undefined;
    const timeout = window.setTimeout(() => setPhase('leave'), Math.max(0, MAX_WAIT_MS - elapsed));
    const skip = (event: KeyboardEvent) => {
      if (['Escape', 'Enter', ' '].includes(event.key)) {
        event.preventDefault(); event.stopPropagation(); setPhase('leave');
      }
    };
    window.addEventListener('keydown', skip, true);
    return () => {
      window.clearTimeout(finish);
      window.clearTimeout(timeout);
      window.removeEventListener('keydown', skip, true);
    };
  }, [phase, preview, ready]);

  useEffect(() => {
    if (phase !== 'leave') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setPhase('gone'), reduced ? REDUCED_LEAVE_MS : LEAVE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === 'gone') return null;
  return (
    <div className={`splash${phase === 'leave' ? ' leave' : ''}`} onClick={() => setPhase('leave')}>
      <span className="sr-only" role="status">{process.env.NEXT_PUBLIC_PRESENTATION_MODE === 'true' ? '雅典健身' : '雅典健身，正在準備會員頁面。可按 Escape 略過開場。'}</span>
      <Meander className="top" />
      <div className="splash-center" aria-hidden="true">
        <div className="splash-emblem">
          <svg className="splash-ring" viewBox="0 0 200 200" aria-hidden="true">
            <circle cx="100" cy="100" r="96" pathLength="1" />
          </svg>
          <span className="splash-logo">
            <svg className="splash-logo-lines" viewBox="0 0 512 512" aria-hidden="true">
              <path className="mark-stroke mark-stem" pathLength="1" d="M181 7 L271 7 Q283 7 287 24 L410 451 Q423 483 446 490 Q452 503 433 505 L376 505 Q364 505 360 489 L242 98 Q238 48 218 34 L179 22 Q170 15 181 7 Z" />
              <path className="mark-stroke mark-sweep" pathLength="1" d="M239 63 C246 145 178 206 110 273 C63 321 43 376 58 423 C74 470 115 499 158 488 C206 475 230 452 219 410 C212 384 193 367 169 359 Q157 350 171 346 C220 341 274 371 286 416 C310 482 229 510 168 507 C102 512 48 477 36 424 C12 338 66 276 122 225 C183 170 233 125 231 73" />
              <path className="mark-stroke mark-head" pathLength="1" d="M154 48 A47 47 0 1 1 154 142 A47 47 0 1 1 154 48 Z" />
            </svg>
            <svg className="splash-logo-fill" viewBox="0 0 512 512" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
              <defs>
                <linearGradient id={`${markId}-ivory`} x1="0" y1="0" x2="1" y2="1">
                  <stop stopColor="#FFF8EB" />
                  <stop offset=".38" stopColor="#F6E4C6" />
                  <stop offset=".68" stopColor="#E8CEAA" />
                  <stop offset="1" stopColor="#FFF0DA" />
                </linearGradient>
                <linearGradient id={`${markId}-glint`}>
                  <stop stopColor="white" stopOpacity="0" />
                  <stop offset=".5" stopColor="white" stopOpacity=".8" />
                  <stop offset="1" stopColor="white" stopOpacity="0" />
                </linearGradient>
                {/* Keep the original bitmap silhouette; only its reveal is animated. */}
                <mask id={`${markId}-shape`} maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512" style={{ maskType: 'alpha' }}>
                  <image href="/brand/athens-mark.png" width="512" height="512" />
                </mask>
                <clipPath id={`${markId}-stem`}>
                  <path d="M170 0 H512 V512 H352 L235 105 L216 38 L170 29 Z" />
                </clipPath>
                <clipPath id={`${markId}-sweep`}>
                  <path clipRule="evenodd" d="M0 0 H246 L252 105 L345 512 H0 Z M103 45 V145 H205 V45 Z" />
                </clipPath>
                <clipPath id={`${markId}-head`}><rect x="103" y="45" width="102" height="101" /></clipPath>
                {/* Right foot → apex → curved stroke → dot. Clips prevent early spill into adjacent parts. */}
                <mask id={`${markId}-reveal`} maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
                  <path className="splash-fill-trace fill-stem" clipPath={`url(#${markId}-stem)`} pathLength="1" d="M480 500 H408 L385 465 L263 30 Q259 16 241 16 H166" />
                  <path className="splash-fill-trace fill-sweep" clipPath={`url(#${markId}-sweep)`} pathLength="1" d="M236 62 C245 149 182 211 119 273 C62 329 43 385 48 423 C68 474 119 501 172 496 C229 488 277 464 266 423 C257 386 218 356 159 352" />
                  <path className="splash-fill-trace fill-head" clipPath={`url(#${markId}-head)`} pathLength="1" d="M212 95 H98" />
                </mask>
              </defs>
              <g mask={`url(#${markId}-shape)`}>
                <g mask={`url(#${markId}-reveal)`}>
                  <rect width="512" height="512" fill={`url(#${markId}-ivory)`} />
                  <rect className="splash-logo-sheen" x="-150" y="0" width="150" height="512" fill={`url(#${markId}-glint)`} />
                </g>
              </g>
            </svg>
          </span>
          <span className="splash-ground" />
        </div>
        <span className="splash-zh">
          <i aria-hidden="true" />
          雅典健身
          <i aria-hidden="true" />
        </span>
        <span className="splash-name">ATHENS FITNESS</span>
        <div className="splash-ideals">
          {IDEALS.map((gr, i) => (
            <span key={gr} className="splash-ideal" style={{ animationDelay: `${1.55 + i * 0.08}s` }}>
              {gr}
            </span>
          ))}
        </div>
      </div>
      <Meander className="bottom" />
      {process.env.NEXT_PUBLIC_PRESENTATION_MODE !== 'true' && <button type="button" className="splash-skip" onClick={() => setPhase('leave')}>略過開場 <span aria-hidden="true">↗</span></button>}
    </div>
  );
}

// Unrelated parent state (member data, navigation, toasts) must not redraw the SVG tree.
export default memo(Splash);
