/**
 * TypeEase AI - Floating popup positioning. Pure and unit tested (no Electron imports).
 *
 * Works in PHYSICAL screen pixels (what the native helper reports). Each display provides its physical
 * bounds and work area plus its scale factor, so mixed-DPI setups and negative coordinates work. The caller
 * converts the result to DIP with screen.screenToDipRect.
 *
 * Rules: anchor on the selection rectangle (fallback: mouse-up point); card 8 px below the selection with
 * its left edge at the selection start; flip above when there is no room below; clamp inside the work area
 * of the monitor that contains the anchor (taskbar excluded) with an 8 px margin.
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

export interface DisplayInfo {
  /** Physical pixels. */
  bounds: Rect;
  /** Physical pixels, taskbar excluded. */
  workArea: Rect;
  scaleFactor: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PlacementInput {
  /** Selection bounding rectangle (physical), when UI Automation provided one. */
  selection?: Rect | null;
  /** Mouse-up point or cursor (physical): fallback anchor. */
  anchor?: Point | null;
  displays: DisplayInfo[];
  /** Card size in DIP (scaled by the target display). */
  card: { width: number; height: number };
  /** Transparent window insets around the card, DIP (shadow room). */
  insets?: Insets;
  /** DIP; defaults: gap 8 below/above the selection, 8 margin to work-area edges. */
  gap?: number;
  margin?: number;
}

export interface Placement {
  /** Window rectangle in physical pixels (card + insets). */
  window: Rect;
  /** Card rectangle in physical pixels. */
  card: Rect;
  placement: "below" | "above";
  displayIndex: number;
  scaleFactor: number;
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export function contains(rect: Rect, p: Point): boolean {
  return p.x >= rect.x && p.x < rect.x + rect.width && p.y >= rect.y && p.y < rect.y + rect.height;
}

function distanceSq(rect: Rect, p: Point): number {
  const dx = p.x < rect.x ? rect.x - p.x : p.x >= rect.x + rect.width ? p.x - (rect.x + rect.width - 1) : 0;
  const dy = p.y < rect.y ? rect.y - p.y : p.y >= rect.y + rect.height ? p.y - (rect.y + rect.height - 1) : 0;
  return dx * dx + dy * dy;
}

/** Index of the display that contains the point, or the nearest one. */
export function displayIndexFor(displays: DisplayInfo[], p: Point): number {
  const inside = displays.findIndex((d) => contains(d.bounds, p));
  if (inside >= 0) return inside;
  let best = 0;
  displays.forEach((d, i) => {
    if (distanceSq(d.bounds, p) < distanceSq(displays[best].bounds, p)) best = i;
  });
  return best;
}

const clamp = (value: number, min: number, max: number) =>
  max < min ? min : Math.min(Math.max(value, min), max);

export function positionPopup(input: PlacementInput): Placement {
  if (input.displays.length === 0) throw new Error("No displays");
  const insetsDip = input.insets ?? NO_INSETS;
  const sel =
    input.selection && input.selection.width > 0 && input.selection.height > 0 ? input.selection : null;
  const fallback = input.displays[0].workArea;
  const anchor: Point = sel
    ? { x: sel.x, y: sel.y + sel.height }
    : (input.anchor ?? { x: fallback.x + fallback.width / 2, y: fallback.y + fallback.height / 2 });

  const displayIndex = displayIndexFor(input.displays, sel ? { x: sel.x + 1, y: sel.y + 1 } : anchor);
  const display = input.displays[displayIndex];
  const s = display.scaleFactor;
  const wa = display.workArea;
  const px = (dip: number) => Math.round(dip * s);

  const cardW = px(input.card.width);
  const gap = px(input.gap ?? 8);
  const margin = px(input.margin ?? 8);
  const ins = {
    top: px(insetsDip.top),
    right: px(insetsDip.right),
    bottom: px(insetsDip.bottom),
    left: px(insetsDip.left),
  };
  // Never taller than the work area (minus margins/insets): the popup must stay fully on screen.
  const cardH = Math.min(
    px(input.card.height),
    wa.height - Math.max(margin, ins.top) - Math.max(margin, ins.bottom),
  );

  const top = sel ? sel.y : anchor.y;
  const bottom = sel ? sel.y + sel.height : anchor.y;

  // Card limits: the card keeps `margin` from the work area; the window (with insets) must also stay inside.
  const minX = wa.x + Math.max(margin, ins.left);
  const maxX = wa.x + wa.width - Math.max(margin, ins.right) - cardW;
  const minY = wa.y + Math.max(margin, ins.top);
  const maxY = wa.y + wa.height - Math.max(margin, ins.bottom) - cardH;

  const below = bottom + gap;
  const above = top - gap - cardH;
  let placement: "below" | "above" = "below";
  let y = below;
  if (below > maxY) {
    if (above >= minY) {
      placement = "above";
      y = above;
    } else {
      // Neither fits fully: use the side with more room, then clamp.
      const roomBelow = wa.y + wa.height - bottom;
      const roomAbove = top - wa.y;
      placement = roomAbove > roomBelow ? "above" : "below";
      y = placement === "above" ? above : below;
    }
  }
  y = clamp(y, minY, maxY);
  const x = clamp(sel ? sel.x : anchor.x, minX, maxX);

  const card: Rect = { x, y, width: cardW, height: cardH };
  return {
    card,
    window: {
      x: x - ins.left,
      y: y - ins.top,
      width: cardW + ins.left + ins.right,
      height: cardH + ins.top + ins.bottom,
    },
    placement,
    displayIndex,
    scaleFactor: s,
  };
}

/**
 * The tallest card (DIP) that fits inside a display's work area with the window insets and margins. The popup
 * renderer never grows its card beyond this, so a short work area cannot clip the footer.
 */
export function maxCardHeightDip(display: DisplayInfo, insets: Insets = NO_INSETS, marginDip = 8): number {
  const usable =
    display.workArea.height / display.scaleFactor -
    Math.max(marginDip, insets.top) -
    Math.max(marginDip, insets.bottom);
  return Math.max(0, Math.floor(usable));
}

/**
 * Resize keeping the edge next to the selection fixed: below → top stays, above → bottom stays.
 * Re-clamps into the work area. Used when the content height changes (no jumping) and after a user drag
 * (`keepTop`).
 */
export function resizeCard(
  current: Placement,
  display: DisplayInfo,
  newCardHeightDip: number,
  insets: Insets = NO_INSETS,
  options: { keepTop?: boolean; margin?: number } = {},
): Placement {
  const s = current.scaleFactor;
  const px = (dip: number) => Math.round(dip * s);
  const ins = {
    top: px(insets.top),
    right: px(insets.right),
    bottom: px(insets.bottom),
    left: px(insets.left),
  };
  const margin = px(options.margin ?? 8);
  const wa = display.workArea;
  const h = Math.min(
    px(newCardHeightDip),
    wa.height - Math.max(margin, ins.top) - Math.max(margin, ins.bottom),
  );
  const anchoredBottom = current.placement === "above" && !options.keepTop;
  let y = anchoredBottom ? current.card.y + current.card.height - h : current.card.y;
  y = clamp(y, wa.y + Math.max(margin, ins.top), wa.y + wa.height - Math.max(margin, ins.bottom) - h);
  const card = { ...current.card, y, height: h };
  return {
    ...current,
    card,
    window: {
      x: card.x - ins.left,
      y: card.y - ins.top,
      width: card.width + ins.left + ins.right,
      height: h + ins.top + ins.bottom,
    },
  };
}
