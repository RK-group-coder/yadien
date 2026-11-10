export const ARM_WINDOW_MS = 4300;
export const DOUBLE_TAP_MS = 400;
export function isDoubleTap(previous: number, now: number) {
  return previous > 0 && now >= previous && now - previous <= DOUBLE_TAP_MS;
}
export type Direction = "left" | "right";
// These are two-sided workspaces, not a bounded previous/next page list.
// Gesture direction only controls animation; either direction opens the other side.
export function workspaceDestination(manager: boolean, internal: boolean, scope: {
  tenant: string; branch: string; staff: string;
}) {
  const path = manager
    ? internal ? "/manager/presentation" : "/manager"
    : internal ? "/sales" : "/sales/internal";
  return `${path}?${new URLSearchParams(scope)}`;
}
export const DEPARTURE_MS = 220;
export function directionOf(dx: number): Direction {
  return dx < 0 ? "left" : "right";
}
export function motionDestination(destination: string, direction: Direction) {
  const url = new URL(destination, "http://local.invalid");
  url.searchParams.set("motion", direction);
  return `${url.pathname}${url.search}${url.hash}`;
}
export function canBegin(deadline: number, now: number) {
  return deadline > 0 && now <= deadline;
}
export function isHorizontal(dx: number, dy: number) {
  return Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.5;
}
export function shouldCommit(
  dx: number,
  dy: number,
  velocity: number,
  width: number,
) {
  const distance = Math.abs(dx), sign = Math.sign(dx);
  return (
    isHorizontal(dx, dy) &&
    distance > 0 &&
    // Shorter deliberate swipes, while preserving axis and minimum-distance guards.
    (distance >= Math.max(48, Math.min(80, width * 0.08)) ||
      (distance >= 28 && velocity * sign >= 0.35))
  );
}
export function visualOffset(dx: number, width: number) {
  return Math.sign(dx) * Math.min(width * 0.65, Math.abs(dx) * 0.8);
}
