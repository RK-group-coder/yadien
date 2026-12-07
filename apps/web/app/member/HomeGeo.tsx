'use client';

import { useEffect, useRef } from 'react';

/**
 * Home background: outline shapes that drift around, bounce off the edges of their area and off
 * each other. Each shape cruises at a speed that slowly swells and fades, collisions kick it
 * faster for a moment, and a hit makes it pop with a small ripple at the contact point.
 * The shapes roam everything between the search bar and the bottom nav, spread fairly evenly; a slight
 * pull leans them toward the lower third, and in the lowest quarter they speed up a little so they
 * collide a bit more there. Every 5.2s a new shape is tossed out of one of four spawn points
 * spread along the bottom edge of the header: it flies down-and-right on a short arc (passing behind
 * the tabs and search bar), then slows into the same free, wandering drift as the rest. Once there are too many, the oldest newcomer fades away.
 * Strength: the pieces are champagne-gold "iron" — weight plates, dumbbell hexes, forged rings — and
 * mass grows with volume (r³), so a big plate barely flinches while it sends a small piece flying;
 * hard hits and thrown pieces landing set off a shockwave sized by the impact.
 * Pure decoration — positions are written straight to the DOM each frame, no React state.
 */
type Kind = 'ring' | 'plate' | 'hex' | 'square' | 'diamond' | 'tri' | 'dot' | 'disc';
type Shape = { kind: Kind; size: number }; // size in px; collisions treat each shape as a circle of about that size
type Area = { x0: number; y0: number; x1: number; y1: number; spawnY: number; blankY?: number }; // relative to the geo layer; spawnY = bottom edge of the header; blankY = bottom of the last home card (the empty strip above the nav starts here)

const SHAPES: Shape[] = [
  { kind: 'plate', size: 104 },
  { kind: 'hex', size: 48 },
  { kind: 'ring', size: 40 },
  { kind: 'square', size: 34 },
  { kind: 'tri', size: 28 },
  { kind: 'dot', size: 13 },
];

const PULL = 4; // px/s² downward while above the lower third — just a slight lean
const LOW_RUSH = 1.3; // speed multiplier inside the lowest quarter
const SPAWN_EVERY = 5200; // ms
const SPAWN_POINTS = [0.14, 0.38, 0.62, 0.86]; // across the width, just under the header; each nudged ±SPAWN_JITTER per toss
const SPAWN_JITTER = 14;
const TOSS_SPEED = [140, 210]; // px/s at launch — thrown hard
const TOSS_ANGLE = [0.12, 0.75]; // rad: down-and-right, from almost flat to fairly steep
const TOSS_GRAVITY = 340; // px/s² while in flight — a heavy arc
const TOSS_TIME = 0.7; // s of flight before it lands (with a shockwave) and settles into free drift
const WANDER = 0.28; // rad/s: how much a drifting shape's heading meanders — low, so they move with intent
const RESTITUTION = 1.08; // a touch over 1 so hits stay lively
const RIPPLE_MIN = 6; // px/s of closing speed below which a bump is too soft for a shockwave
// weight = how often each newcomer is picked; the small ones turn up only now and then
const SPAWN_SHAPES: (Shape & { weight: number })[] = [
  { kind: 'plate', size: 56, weight: 4 },
  { kind: 'ring', size: 40, weight: 3 },
  { kind: 'hex', size: 36, weight: 4 },
  { kind: 'square', size: 34, weight: 3 },
  { kind: 'tri', size: 30, weight: 2 },
  { kind: 'diamond', size: 18, weight: 1 },
  { kind: 'disc', size: 18, weight: 1 },
  { kind: 'dot', size: 11, weight: 1 },
];
const SPAWN_TOTAL = SPAWN_SHAPES.reduce((n, s) => n + s.weight, 0);
const MAX_SPAWNED = 3; // newcomers alive at once
const FADE_IN = 0.6; // s
const FADE_OUT = 0.9; // s
const BLANK_MIN = 2; // on load, at least this many shapes grow in the empty strip under the last home card

/** everything between the tabs under the header and the top of the bottom nav */
function homeArea(box: HTMLElement): Area {
  const b = box.getBoundingClientRect();
  const screen = box.parentElement!;
  const top = (screen.querySelector('.home-tabs') ?? screen.querySelector('.hud'))?.getBoundingClientRect();
  const nav = screen.parentElement?.querySelector('.bottom-nav')?.getBoundingClientRect();
  const hud = screen.querySelector('.hud')?.getBoundingClientRect();
  const list = screen.querySelector('.home-entry-list')?.getBoundingClientRect();
  return { x0: 0, y0: (top ? top.bottom - b.top : 0) + 6, x1: b.width, y1: (nav ? nav.top : b.bottom - 90) - b.top - 4, spawnY: hud ? hud.bottom - b.top : 0, blankY: list ? list.bottom - b.top + 2 : undefined };
}

interface Body {
  el: HTMLSpanElement;
  r: number;
  m: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  base: number; // cruising speed (px/s)
  phase: number;
  freq: number;
  hit: number; // 1 right after a collision, decays to 0
  life: number; // 0 → 1 while popping in, back to 0 while fading out
  spawned: boolean;
  dying: boolean;
  toss: number; // seconds of thrown flight left
  settle: number; // seconds of quicker slowing-down right after a toss
  wander: number; // phase of the heading meander
  entering: boolean; // newcomer still above the drift area (thrown in from under the header)
}

function GeoField({ shapes, area, className, speed }: { shapes: Shape[]; area: (box: HTMLElement) => Area; className: string; speed: number }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = root.current;
    if (!box) return;
    const els = Array.from(box.querySelectorAll<HTMLSpanElement>('.geo'));
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    let A = area(box);

    const makeBody = (el: HTMLSpanElement, r: number, x: number, y: number, angle: number, spawned: boolean): Body => {
      const base = rand(6, 14) * speed * (r > 40 ? 0.5 : r > 20 ? 0.8 : 1.1); // the big ones lumber, the small ones dart
      el.style.setProperty('--s', `${r * 2}px`);
      return { el, r, m: r * r * r, x, y, vx: Math.cos(angle) * base, vy: Math.sin(angle) * base, rot: rand(0, 360), spin: rand(-24, 24) * Math.min(1, 18 / r), base, phase: rand(0, Math.PI * 2), freq: rand(0.15, 0.4), hit: 0, life: spawned ? 0 : 1, spawned, dying: false, toss: 0, settle: 0, wander: rand(0, 100), entering: false };
    };

    const bodies: Body[] = [];

    // seed the empty strip above the nav first: the biggest shapes that fit, side by side, growing in
    const blankH = A.blankY != null ? A.y1 - A.blankY : 0;
    const seeded = new Set<number>();
    if (blankH > 0) {
      const fit = shapes.map((s, i) => [s.size, i]).filter(([size]) => size <= Math.min(blankH - 4, 60)).sort((a, b) => b[0] - a[0]);
      const pickN = Math.min(fit.length, blankH >= 110 ? BLANK_MIN + 1 : BLANK_MIN);
      // alternate big and small so the strip doesn't get a row of look-alikes
      const picks = Array.from({ length: pickN }, (_, k) => fit[k % 2 ? fit.length - 1 - (k >> 1) : k >> 1][1]);
      picks.forEach((i, k) => {
        const r = shapes[i].size / 2;
        const slot = (A.x1 - A.x0) / pickN;
        const x = A.x0 + slot * (k + 0.5) + rand(-slot * 0.25, slot * 0.25);
        const y = rand(A.blankY! + r, Math.max(A.blankY! + r, A.y1 - r));
        const b = makeBody(els[i], r, x, y, rand(0, Math.PI * 2), false);
        b.life = -0.4 - k * 0.35; // pop in one after another, shortly after the page shows
        bodies.push(b);
        seeded.add(i);
      });
    }

    // scatter the rest evenly without overlaps (give up after a few tries if it's cramped)
    els.forEach((el, i) => {
      if (seeded.has(i)) return;
      const r = shapes[i].size / 2;
      let x = 0;
      let y = 0;
      for (let t = 0; t < 40; t++) {
        x = rand(A.x0 + r, Math.max(A.x0 + r, A.x1 - r));
        y = rand(A.y0 + r, Math.max(A.y0 + r, A.y1 - r));
        if (bodies.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + r + 4)) break;
      }
      bodies.push(makeBody(el, r, x, y, rand(0, Math.PI * 2), false));
    });

    /** centre of spawn point i: just under the header, clear of its edge by the jitter */
    const spawnAt = (i: number) => [A.x0 + (A.x1 - A.x0) * SPAWN_POINTS[i], A.spawnY + SPAWN_JITTER + 4];

    // a newcomer is tossed out of a random spawn point on a short down-and-right arc
    const spawn = () => {
      let pick = Math.random() * SPAWN_TOTAL;
      const shape = SPAWN_SHAPES.find((s) => (pick -= s.weight) < 0) ?? SPAWN_SHAPES[0];
      const at = Math.floor(Math.random() * SPAWN_POINTS.length);
      const [px, py] = spawnAt(at);
      const el = document.createElement('span');
      el.className = `geo geo-${shape.kind}`;
      el.style.width = el.style.height = `${shape.size}px`;
      box.appendChild(el);
      const b = makeBody(el, shape.size / 2, px + rand(-SPAWN_JITTER, SPAWN_JITTER), py + rand(-SPAWN_JITTER, SPAWN_JITTER), 0, true);
      b.entering = true;
      const v = rand(TOSS_SPEED[0], TOSS_SPEED[1]);
      const a = rand(TOSS_ANGLE[0], TOSS_ANGLE[1]);
      b.vx = Math.cos(a) * v;
      b.vy = Math.sin(a) * v;
      b.toss = TOSS_TIME;
      b.spin *= 4; // tumbles while flying
      bodies.push(b);
      draw(b);
      const alive = bodies.filter((o) => o.spawned && !o.dying);
      if (alive.length > MAX_SPAWNED) alive[0].dying = true;
    };

    const draw = (b: Body) => {
      const life = Math.max(0, b.life); // below 0 = still waiting to appear
      const grow = 1 - (1 - life) ** 3; // ease-out pop
      b.el.style.transform = `translate3d(${b.x - b.r}px, ${b.y - b.r}px, 0) rotate(${b.rot}deg) scale(${(1 + Math.min(0.3, 4 / b.r) * b.hit) * (0.2 + 0.8 * grow)})`;
      b.el.style.setProperty('--hit', String(b.hit));
      b.el.style.setProperty('--life', String(life));
    };

    const ripple = (x: number, y: number, imp: number) => {
      const sp = document.createElement('span');
      sp.className = 'geo-ripple';
      sp.style.setProperty('--imp', imp.toFixed(2));
      sp.style.left = `${x}px`;
      sp.style.top = `${y}px`;
      sp.addEventListener('animationend', () => sp.remove());
      box.appendChild(sp);
    };

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) bodies.forEach((b) => (b.life = 1));
    bodies.forEach(draw);
    box.classList.add('ready');
    if (still) return;

    let raf = 0;
    let last = performance.now();
    let nextSpawn = last + SPAWN_EVERY;
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05); // don't jump after the tab was in the background
      last = now;
      const t = now / 1000;
      A = area(box);
      if (now >= nextSpawn) {
        spawn();
        nextSpawn = Math.max(nextSpawn + SPAWN_EVERY, now); // after a background tab, don't fire a burst
      }
      const third = A.y1 - (A.y1 - A.y0) / 3;
      const quarter = A.y1 - (A.y1 - A.y0) / 4;

      for (const b of bodies) {
        let next: number;
        if (b.toss > 0) {
          // thrown: plain projectile motion, gravity bends the path into an arc
          b.toss -= dt;
          b.vy += TOSS_GRAVITY * dt;
          next = Math.hypot(b.vx, b.vy);
          if (b.toss <= 0) {
            // landing: break off in a random direction (not straight down) and slow down quickly into drift
            const h = b.entering ? rand(0.3, Math.PI - 0.3) : rand(0, Math.PI * 2); // still above the area: keep heading in
            const v = next * 0.45;
            b.vx = Math.cos(h) * v;
            b.vy = Math.sin(h) * v;
            b.spin /= 4;
            b.settle = 1.5;
            b.hit = 1;
            ripple(b.x, b.y + b.r * 0.6, Math.min(1, b.r / 28)); // lands with a thud
          }
        } else {
          // above the lower third, bend the path downward a touch so shapes spend a bit more time near the bottom
          if (b.y < third) b.vy += PULL * dt;
          // heading meanders left and right so the drift looks free rather than straight
          const turn = WANDER * Math.sin(t * 0.7 + b.wander) * dt;
          const c = Math.cos(turn);
          const s = Math.sin(turn);
          [b.vx, b.vy] = [b.vx * c - b.vy * s, b.vx * s + b.vy * c];
          // speed drifts between ~0.3× and ~1.9× cruising (faster in the lowest quarter); after a hit or a toss it eases back toward that target
          const target = b.base * (1.1 + 0.8 * Math.sin(t * b.freq * Math.PI * 2 + b.phase)) * (b.y > quarter ? LOW_RUSH : 1);
          const sp = Math.hypot(b.vx, b.vy) || 1;
          b.settle = Math.max(0, b.settle - dt);
          next = sp + (target - sp) * Math.min(1, dt * (b.settle > 0 ? 2.4 : 0.9));
          b.vx = (b.vx / sp) * next;
          b.vy = (b.vy / sp) * next;
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.rot += b.spin * dt * Math.min(3, 0.5 + next / b.base / 2);
        b.hit = Math.max(0, b.hit - dt * 2.2);
        b.life = b.dying ? b.life - dt / FADE_OUT : Math.min(1, b.life + dt / FADE_IN);

        if (b.x < A.x0 + b.r) { b.x = A.x0 + b.r; b.vx = Math.abs(b.vx); }
        else if (b.x > A.x1 - b.r) { b.x = A.x1 - b.r; b.vx = -Math.abs(b.vx); }
        if (b.entering && b.y >= A.y0 + b.r) b.entering = false;
        const top = b.entering ? A.spawnY + b.r : A.y0 + b.r; // newcomers may cross the tabs / search band on their way in
        if (b.y < top) { b.y = top; b.vy = Math.abs(b.vy); }
        else if (b.y > A.y1 - b.r) { b.y = A.y1 - b.r; b.vy = -Math.abs(b.vy); }
      }

      // elastic collisions between every pair
      for (let i = 0; i < bodies.length; i++)
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          if (a.dying || b.dying) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const min = a.r + b.r;
          if (d >= min || d === 0) continue;
          const nx = dx / d;
          const ny = dy / d;
          // push apart so they don't stick
          const push = (min - d) / 2;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel >= 0) continue; // already separating
          const imp = (-(1 + RESTITUTION) * rel) / (1 / a.m + 1 / b.m);
          a.vx -= (imp / a.m) * nx;
          a.vy -= (imp / a.m) * ny;
          b.vx += (imp / b.m) * nx;
          b.vy += (imp / b.m) * ny;
          a.spin = -a.spin;
          b.spin = -b.spin;
          // the lighter piece takes the hit; the heavier one hardly notices
          const share = a.m / (a.m + b.m);
          a.hit = Math.max(a.hit, 1 - share);
          b.hit = Math.max(b.hit, share);
          if (-rel > RIPPLE_MIN) ripple(a.x + nx * a.r, a.y + ny * a.r, Math.min(1, -rel / 60 + Math.min(a.r, b.r) / 60));
        }

      for (let i = bodies.length - 1; i >= 0; i--)
        if (bodies[i].dying && bodies[i].life <= 0) {
          bodies[i].el.remove();
          bodies.splice(i, 1);
        }
      bodies.forEach(draw);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      box.querySelectorAll('.geo-ripple').forEach((n) => n.remove());
      bodies.forEach((b) => b.spawned && b.el.remove());
    };
  }, [shapes, area, speed]);

  return (
    <div ref={root} className={`geo-field ${className}`} aria-hidden="true">
      {shapes.map((s, i) => (
        <span key={i} className={`geo geo-${s.kind}`} style={{ width: s.size, height: s.size, ['--s' as string]: `${s.size}px` }} />
      ))}
    </div>
  );
}

export default function HomeGeo() {
  return <GeoField shapes={SHAPES} area={homeArea} className="home-geo" speed={1} />;
}
