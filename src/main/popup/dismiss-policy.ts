/**
 * TypeEase AI - When the floating popup closes by itself. Pure and unit tested.
 */
export const OUTSIDE_CLICK_GRACE_MS = 300;

export interface DismissContext {
  visible: boolean;
  closing: boolean;
  pinned: boolean;
  dragging: boolean;
  shownAt: number;
  now: number;
}

/** A mouse button went down somewhere: close only for a genuine click outside the popup. */
export function shouldDismissOnPointerDown(ctx: DismissContext, insidePopup: boolean): boolean {
  if (!ctx.visible || ctx.closing || ctx.pinned || ctx.dragging || insidePopup) return false;
  return ctx.now - ctx.shownAt >= OUTSIDE_CLICK_GRACE_MS;
}

export type ForegroundDecision = "ignore" | "close" | "invalidate";

/**
 * The foreground window changed (e.g. Alt+Tab). The non-activating popup never becomes foreground, so a
 * change always means the user left the target app. Pinned popups stay but the selection is no longer valid.
 */
export function onForegroundChange(
  ctx: Pick<DismissContext, "visible" | "closing" | "pinned">,
  targetWindow: string | null,
  newWindow: string,
): ForegroundDecision {
  if (!ctx.visible || ctx.closing || (targetWindow !== null && newWindow === targetWindow)) return "ignore";
  return ctx.pinned ? "invalidate" : "close";
}
