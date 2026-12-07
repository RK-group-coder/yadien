import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARM_WINDOW_MS,
  canBegin,
  isHorizontal,
  shouldCommit,
  visualOffset,
  directionOf,
  motionDestination,
  isDoubleTap,
  DOUBLE_TAP_MS,
  workspaceDestination,
} from "./headerGesture";
test("sales and manager workspaces cycle indefinitely in either direction", () => {
  const scope = { tenant: "t", branch: "b", staff: "s" };
  for (const manager of [false, true]) {
    for (const startInternal of [false, true]) {
      for (const directions of [Array(20).fill("left"), Array(20).fill("right"), Array.from({ length: 20 }, (_, i) => i % 2 ? "right" : "left")]) {
        let internal = startInternal;
        for (const direction of directions) {
          const url = new URL(motionDestination(workspaceDestination(manager, internal, scope), direction), "http://local.invalid");
          internal = !internal;
          assert.equal(url.pathname, manager ? internal ? "/manager" : "/manager/presentation" : internal ? "/sales/internal" : "/sales");
          assert.equal(url.searchParams.get("motion"), direction);
          for (const [key, value] of Object.entries(scope)) assert.equal(url.searchParams.get(key), value);
        }
        assert.equal(internal, startInternal);
      }
    }
  }
});
test("a single or slow tap does not arm; two taps within 400 ms do", () => {
  assert.equal(DOUBLE_TAP_MS, 400);
  assert.equal(isDoubleTap(0, 1000), false);
  assert.equal(isDoubleTap(1000, 1200), true);
  assert.equal(isDoubleTap(1000, 1400), true);
  assert.equal(isDoubleTap(1000, 1401), false);
  assert.equal(isDoubleTap(1000, 999), false);
  // Clearing the previous tap after activation means a third tap cannot re-arm.
  assert.equal(isDoubleTap(0, 1300), false);
});
test("logo activation lasts exactly 4.3 seconds for beginning a gesture", () => {
  const now = 1000,
    end = now + ARM_WINDOW_MS;
  assert.equal(ARM_WINDOW_MS, 4300);
  assert.equal(canBegin(0, 0), false);
  assert.equal(canBegin(end, now), true);
  assert.equal(canBegin(end, 5300), true);
  assert.equal(canBegin(end, 5301), false);
});
test("vertical scrolling, taps, small drags and diagonal gestures never navigate", () => {
  for (const [dx, dy] of [
    [0, 0],
    [5, 1],
    [30, 0],
    [90, 120],
    [100, 90],
  ])
    {
      assert.equal(shouldCommit(dx, dy, 0, 1024), false);
      assert.equal(shouldCommit(-dx, dy, 0, 1024), false);
    }
  assert.equal(isHorizontal(5, 0), false);
});
test("either direction commits on both public and internal pages", () => {
  for (const width of [375, 768, 1024, 1366]) {
    assert.equal(shouldCommit(-140, 4, 0, width), true);
    assert.equal(shouldCommit(140, 4, 0, width), true);
  }
});
test("a deliberate flick can commit, but tiny flicks and paused short swipes do not", () => {
  for (const sign of [-1, 1]) {
    assert.equal(shouldCommit(sign * 40, 2, sign * 0.8, 1024), true);
    assert.equal(shouldCommit(sign * 25, 2, sign * 2, 1024), false);
    assert.equal(shouldCommit(sign * 40, 2, 0, 1024), false);
    assert.equal(shouldCommit(sign * 40, 2, -sign, 1024), false);
  }
});
test("shorter swipes respond symmetrically without accepting jitter or vertical scrolling", () => {
  for (const width of [375, 768, 1024, 1366]) {
    const threshold = Math.max(48, Math.min(80, width * 0.08));
    for (const sign of [-1, 1]) {
      assert.equal(shouldCommit(sign * threshold, 3, 0, width), true);
      assert.equal(shouldCommit(sign * (threshold - 1), 3, 0, width), false);
      assert.equal(shouldCommit(sign * 28, 3, sign * 0.35, width), true);
      assert.equal(shouldCommit(sign * 27, 3, sign * 2, width), false);
      assert.equal(shouldCommit(sign * 28, 3, sign * 0.34, width), false);
      assert.equal(shouldCommit(sign * 28, 3, -sign, width), false);
      assert.equal(shouldCommit(sign * threshold, threshold, sign, width), false);
    }
  }
  assert.equal(isHorizontal(9, 2), true);
  assert.equal(isHorizontal(8, 0), false);
});
test("movement is symmetric, follows reversals and stays bounded", () => {
  assert.equal(visualOffset(0, 1024), 0);
  for (const sign of [-1, 1]) {
    assert.equal(visualOffset(sign * 100, 1024), sign * 80);
    assert.equal(visualOffset(sign * 2000, 1024), sign * 1024 * 0.65);
  }
  assert.equal(directionOf(-100), "left");
  assert.equal(directionOf(100), "right");
});
test("all four destinations follow the actual swipe while retaining account scope", () => {
  for (const path of ["/sales", "/sales/internal", "/manager", "/manager/presentation"]) {
    for (const direction of ["left", "right"] as const) {
      const url = new URL(motionDestination(`${path}?tenant=t&branch=b&staff=s&motion=old#section`, direction), "http://local.invalid");
      assert.equal(url.pathname, path);
      assert.equal(url.searchParams.get("motion"), direction);
      assert.equal(url.searchParams.getAll("motion").length, 1);
      assert.equal(url.searchParams.get("tenant"), "t");
      assert.equal(url.searchParams.get("branch"), "b");
      assert.equal(url.searchParams.get("staff"), "s");
      assert.equal(url.hash, "#section");
    }
  }
});
