"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode, PointerEvent, KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ARM_WINDOW_MS,
  DEPARTURE_MS,
  directionOf,
  isDoubleTap,
  motionDestination,
  canBegin,
  isHorizontal,
  shouldCommit,
  visualOffset,
} from "./headerGesture";
import type { Direction } from "./headerGesture";
type Gesture = {
  id: number;
  x: number;
  y: number;
  lastX: number;
  lastAt: number;
  dx: number;
  dy: number;
  velocity: number;
  horizontal: boolean;
};
export default function SwipeHeader({
  children,
  destination,
  disabled,
  beforeSwitch,
  onMotion,
  className = '',
  brandTitle = '雅典健身',
  brandCaption = 'ATHENS FITNESS',
}: {
  children: ReactNode;
  destination: string;
  disabled: boolean;
  beforeSwitch: () => boolean;
  onMotion: (offset: number, phase: "idle" | "dragging" | "leaving") => void;
  className?: string;
  brandTitle?: string;
  brandCaption?: string;
}) {
  const router = useRouter(),
    header = useRef<HTMLElement>(null),
    deadline = useRef(0),
    lastLogoTap = useRef(0),
    gesture = useRef<Gesture | null>(null),
    locked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    navigationTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    frame = useRef<number | null>(null);
  const wheel = useRef<{ dx: number; at: number } | null>(null),
    [armed, setArmed] = useState(false);
  const offset = useRef(0);
  const latest = useRef({
    disabled,
    beforeSwitch,
    onMotion,
    destination,
  });
  latest.current = { disabled, beforeSwitch, onMotion, destination };
  const disarm = useCallback(() => {
    deadline.current = 0;
    setArmed(false);
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const reset = useCallback(() => {
    gesture.current = null;
    wheel.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    offset.current = 0;
    latest.current.onMotion(0, "idle");
  }, []);
  const move = useCallback((dx: number) => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      offset.current = visualOffset(
        dx,
        header.current?.clientWidth ?? 1024,
      );
      latest.current.onMotion(offset.current, "dragging");
    });
  }, []);
  const commit = useCallback((direction: Direction) => {
    if (locked.current || latest.current.disabled) {
      reset();
      return;
    }
    const exitDistance = Math.max(window.innerWidth, Math.abs(offset.current)) + 32;
    disarm();
    reset();
    if (!latest.current.beforeSwitch()) return;
    locked.current = true;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    latest.current.onMotion(
      direction === "left" ? -exitDistance : exitDistance,
      "leaving",
    );
    navigationTimer.current = setTimeout(
      () => router.push(motionDestination(latest.current.destination, direction), { scroll: true }),
      reduced ? 0 : DEPARTURE_MS,
    );
    // Keep the current page usable if a route load is interrupted or fails.
    timer.current = setTimeout(() => {
      locked.current = false;
      reset();
    }, 4500);
  }, [disarm, reset, router]);
  function arm() {
    if (disabled || locked.current) return;
    reset();
    deadline.current = performance.now() + ARM_WINDOW_MS;
    setArmed(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      deadline.current = 0;
      setArmed(false);
    }, ARM_WINDOW_MS);
    router.prefetch(motionDestination(destination, "left"));
    router.prefetch(motionDestination(destination, "right"));
  }
  function tapLogo() {
    if (disabled || locked.current) return;
    const now = performance.now();
    if (isDoubleTap(lastLogoTap.current, now)) {
      lastLogoTap.current = 0;
      arm();
    } else {
      lastLogoTap.current = now;
    }
  }
  function down(e: PointerEvent<HTMLElement>) {
    if (
      e.button !== 0 ||
      !e.isPrimary ||
      disabled ||
      locked.current ||
      !canBegin(deadline.current, performance.now())
    )
      return;
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastAt: performance.now(),
      dx: 0,
      dy: 0,
      velocity: 0,
      horizontal: false,
    };
    disarm();
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function drag(e: PointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    g.dx = e.clientX - g.x;
    g.dy = e.clientY - g.y;
    if (
      !g.horizontal &&
      Math.abs(g.dy) > 12 &&
      Math.abs(g.dy) > Math.abs(g.dx)
    ) {
      reset();
      return;
    }
    const now = performance.now(),
      dt = now - g.lastAt;
    if (dt > 0) {
      g.velocity = (e.clientX - g.lastX) / dt;
      g.lastX = e.clientX;
      g.lastAt = now;
    }
    if (isHorizontal(g.dx, g.dy)) g.horizontal = true;
    if (g.horizontal) {
      e.preventDefault();
      move(g.dx);
    }
  }
  function end(e: PointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const velocity = performance.now() - g.lastAt > 100 ? 0 : g.velocity;
    const go = shouldCommit(
      e.clientX - g.x,
      e.clientY - g.y,
      velocity,
      header.current?.clientWidth ?? 1024,
    );
    gesture.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (go) commit(directionOf(e.clientX - g.x));
    else reset();
  }
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") {
      lastLogoTap.current = 0;
      disarm();
      reset();
      return;
    }
    if (
      canBegin(deadline.current, performance.now()) &&
      (e.key === "ArrowRight" || e.key === "ArrowLeft")
    ) {
      e.preventDefault();
      commit(e.key === "ArrowLeft" ? "left" : "right");
    }
  }
  useEffect(() => {
    // Sibling routes may reuse this header. Never carry the outgoing gesture's
    // lock, timers or offset into the next side of the workspace.
    if (navigationTimer.current) clearTimeout(navigationTimer.current);
    if (wheelTimer.current) clearTimeout(wheelTimer.current);
    locked.current = false;
    lastLogoTap.current = 0;
    disarm();
    reset();
    router.prefetch(motionDestination(destination, "left"));
    router.prefetch(motionDestination(destination, "right"));
  }, [destination, router, disarm, reset]);
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (latest.current.disabled || locked.current || e.ctrlKey) return;
      const horizontal =
        Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5 && Math.abs(e.deltaX) > 0;
      if (!horizontal) return;
      if (!wheel.current) {
        if (!canBegin(deadline.current, performance.now())) return;
        wheel.current = { dx: 0, at: performance.now() };
        disarm();
      }
      e.preventDefault();
      wheel.current.dx -=
        e.deltaX *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1);
      move(wheel.current.dx);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      const w = wheel.current;
      if (shouldCommit(w.dx, 0, 0, el.clientWidth)) {
        wheel.current = null;
        commit(directionOf(w.dx));
        return;
      }
      wheelTimer.current = setTimeout(reset, 150);
    };
    const cancel = () => {
      lastLogoTap.current = 0;
      disarm();
      reset();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
      if (timer.current) clearTimeout(timer.current);
      if (navigationTimer.current) clearTimeout(navigationTimer.current);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [commit, disarm, move, reset]);
  return (
    <header
      ref={header}
      className={`sal-top sal-swipe-header ${className}${armed ? " is-armed" : ""}`}
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={end}
      onPointerCancel={reset}
      onLostPointerCapture={() => {
        if (gesture.current) reset();
      }}
      onKeyDown={keys}
    >
      <span className="hud-deco" aria-hidden="true">
        <span className="brand-mark sal-header-watermark" />
      </span>
      <div className="sal-brand-lockup">
        <button
          type="button"
          data-brand-trigger
          className="sal-logo-trigger"
          onClick={tapLogo}
          disabled={disabled}
          aria-label="雅典健身"
          aria-describedby="sal-logo-gesture-help"
        >
          <span
            className="brand-mark sal-brand-logo brand-mark-sal-logo"
            aria-hidden="true"
          />
        </button>
        <span>
          <small>{brandCaption}</small>
          <strong>{brandTitle}</strong>
        </span>
      </div>
      <span className="sr-only" id="sal-logo-gesture-help">
        連點兩下標誌後，4.3 秒內在頁首開始向左或向右滑動，即可切換至另一頁；
        也可按鍵盤左右方向鍵切換。Escape 取消。
      </span>
      {children}
    </header>
  );
}
