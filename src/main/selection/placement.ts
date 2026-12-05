/**
 * TypeEase AI - Where to put the floating selection button. Pure (DIP coordinates), unit tested.
 */
export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Button window size. The window always matches the pill exactly (no transparent click-blocking area):
 * it starts collapsed ("Improve") and grows to the right on hover ("Improve with TypeEase AI").
 * Placement reserves the expanded width so the expansion never runs off-screen.
 */
export const BUTTON_WINDOW = { width: 230, height: 40 } as const;
export const BUTTON_COLLAPSED_WIDTH = 112;
export const BUTTON_MIN_WIDTH = 40;
/** Offset of the pill's left edge inside the window. */
export const PILL_INSET_X = 2;
const GAP = 6;

/**
 * Below the selection, starting at the pointer's x (where the user finished selecting).
 * Flips above the selection when there is no room below; always kept inside the work area.
 */
export function placeButton(
  anchor: Point,
  selection: Rect | null,
  workArea: Rect,
  size = BUTTON_WINDOW,
): Point {
  const top = selection ? selection.y : anchor.y;
  const bottom = selection ? selection.y + selection.height : anchor.y + 12;

  let x = Math.round(anchor.x - PILL_INSET_X - 14);
  let y = Math.round(bottom + GAP);
  if (y + size.height > workArea.y + workArea.height) {
    y = Math.round(top - GAP - size.height);
  }

  x = Math.min(Math.max(x, workArea.x), workArea.x + workArea.width - size.width);
  y = Math.min(Math.max(y, workArea.y), workArea.y + workArea.height - size.height);
  return { x, y };
}

export function containsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height
  );
}
