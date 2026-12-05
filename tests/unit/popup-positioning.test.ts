import { describe, expect, it } from "vitest";
import {
  type DisplayInfo,
  displayIndexFor,
  positionPopup,
  resizeCard,
} from "../../src/main/windows/positioning";
import { POPUP_INSETS } from "../../src/shared/popup/types";

/** A display described in DIP, converted to physical pixels like Electron does on Windows. */
function display(
  x: number,
  y: number,
  widthDip: number,
  heightDip: number,
  scale: number,
  taskbarDip = 48,
): DisplayInfo {
  const w = Math.round(widthDip * scale);
  const h = Math.round(heightDip * scale);
  return {
    bounds: { x, y, width: w, height: h },
    workArea: { x, y, width: w, height: h - Math.round(taskbarDip * scale) },
    scaleFactor: scale,
  };
}

const card = { width: 380, height: 200 };
const single100 = [display(0, 0, 1920, 1080, 1)];

describe("popup positioning", () => {
  it("places the card 8 px below the selection, left edge at the selection start", () => {
    const p = positionPopup({
      selection: { x: 300, y: 200, width: 250, height: 20 },
      displays: single100,
      card,
    });
    expect(p.placement).toBe("below");
    expect(p.card).toEqual({ x: 300, y: 228, width: 380, height: 200 });
  });

  it("adds the transparent insets around the card for the window", () => {
    const p = positionPopup({
      selection: { x: 300, y: 200, width: 250, height: 20 },
      displays: single100,
      card,
      insets: POPUP_INSETS,
    });
    expect(p.window).toEqual({
      x: 300 - POPUP_INSETS.left,
      y: 228 - POPUP_INSETS.top,
      width: 380 + POPUP_INSETS.left + POPUP_INSETS.right,
      height: 200 + POPUP_INSETS.top + POPUP_INSETS.bottom,
    });
  });

  it("flips above when there is no room below", () => {
    const p = positionPopup({
      selection: { x: 300, y: 900, width: 200, height: 20 },
      displays: single100,
      card,
    });
    expect(p.placement).toBe("above");
    expect(p.card.y + p.card.height).toBe(900 - 8);
  });

  it("keeps out of the taskbar (work area) at the bottom edge", () => {
    // Work area ends at 1032; below would end at 1000 + 20 + 8 + 200 > 1024.
    const p = positionPopup({
      selection: { x: 10, y: 1000, width: 100, height: 20 },
      displays: single100,
      card,
    });
    expect(p.placement).toBe("above");
    expect(p.card.y + p.card.height).toBeLessThanOrEqual(1032 - 8);
  });

  it("clamps to the right and left edges with an 8 px margin", () => {
    const right = positionPopup({
      selection: { x: 1800, y: 100, width: 100, height: 20 },
      displays: single100,
      card,
    });
    expect(right.card.x + right.card.width).toBe(1920 - 8);
    const left = positionPopup({
      selection: { x: 2, y: 100, width: 100, height: 20 },
      displays: single100,
      card,
    });
    expect(left.card.x).toBe(8);
  });

  it("keeps the window (with insets) on screen at the edges", () => {
    const p = positionPopup({
      selection: { x: 1800, y: 100, width: 100, height: 20 },
      displays: single100,
      card,
      insets: POPUP_INSETS,
    });
    expect(p.window.x + p.window.width).toBeLessThanOrEqual(1920);
    expect(p.window.x).toBeGreaterThanOrEqual(0);
  });

  it("clamps when neither above nor below fits fully (tall selection)", () => {
    const p = positionPopup({
      selection: { x: 100, y: 20, width: 600, height: 990 },
      displays: single100,
      card,
    });
    expect(p.card.y).toBeGreaterThanOrEqual(8);
    expect(p.card.y + p.card.height).toBeLessThanOrEqual(1032 - 8);
  });

  it("falls back to the mouse-up point when there is no selection rectangle", () => {
    const p = positionPopup({ selection: null, anchor: { x: 640, y: 400 }, displays: single100, card });
    expect(p.card.x).toBe(640);
    expect(p.card.y).toBe(408);
  });

  it("ignores an empty selection rectangle", () => {
    const p = positionPopup({
      selection: { x: 0, y: 0, width: 0, height: 0 },
      anchor: { x: 640, y: 400 },
      displays: single100,
      card,
    });
    expect(p.card.x).toBe(640);
  });

  it.each([1, 1.25, 1.5, 2])("scales the card by the display scale factor (%s)", (scale) => {
    const p = positionPopup({
      selection: { x: 200, y: 200, width: 100, height: 20 },
      displays: [display(0, 0, 1920, 1080, scale)],
      card,
    });
    expect(p.scaleFactor).toBe(scale);
    expect(p.card.width).toBe(Math.round(380 * scale));
    expect(p.card.height).toBe(Math.round(200 * scale));
    expect(p.card.y).toBe(220 + Math.round(8 * scale));
  });

  describe("multi-monitor", () => {
    // Primary 125 % at the origin, secondary 100 % to the LEFT (negative coordinates).
    const primary = display(0, 0, 1920, 1080, 1.25);
    const leftMonitor = display(-1920, 0, 1920, 1080, 1);
    const displays = [primary, leftMonitor];

    it("uses the monitor that contains the selection (negative coordinates)", () => {
      const p = positionPopup({ selection: { x: -1500, y: 300, width: 200, height: 20 }, displays, card });
      expect(p.displayIndex).toBe(1);
      expect(p.scaleFactor).toBe(1);
      expect(p.card.x).toBe(-1500);
      expect(p.card.width).toBe(380);
    });

    it("clamps inside the selection's monitor, not across the boundary", () => {
      const p = positionPopup({ selection: { x: -200, y: 300, width: 150, height: 20 }, displays, card });
      expect(p.displayIndex).toBe(1);
      expect(p.card.x + p.card.width).toBeLessThanOrEqual(-8);
    });

    it("uses the 125 % monitor's scale on the primary (mixed DPI)", () => {
      const p = positionPopup({ selection: { x: 100, y: 300, width: 150, height: 20 }, displays, card });
      expect(p.displayIndex).toBe(0);
      expect(p.card.width).toBe(475);
    });

    it("monitor above the primary (negative y) and a 150/200 % pair", () => {
      const top = display(0, -2160, 1920, 1080, 2);
      const side = display(2400, 0, 1920, 1080, 1.5);
      const all = [primary, top, side];
      const a = positionPopup({
        selection: { x: 500, y: -1000, width: 100, height: 40 },
        displays: all,
        card,
      });
      expect(a.displayIndex).toBe(1);
      expect(a.card.width).toBe(760);
      expect(a.card.y).toBe(-1000 + 40 + 16);
      const b = positionPopup({
        selection: { x: 4200, y: 200, width: 100, height: 30 },
        displays: all,
        card,
      });
      expect(b.displayIndex).toBe(2);
      expect(b.card.x + b.card.width).toBeLessThanOrEqual(2400 + 2880 - 12);
    });

    it("picks the nearest monitor for a point outside every monitor", () => {
      expect(displayIndexFor(displays, { x: -3000, y: 100 })).toBe(1);
      expect(displayIndexFor(displays, { x: 5000, y: 100 })).toBe(0);
    });
  });

  describe("resizeCard", () => {
    it("keeps the top edge when placed below", () => {
      const p = positionPopup({
        selection: { x: 300, y: 200, width: 100, height: 20 },
        displays: single100,
        card,
      });
      const r = resizeCard(p, single100[0], 300);
      expect(r.card.y).toBe(p.card.y);
      expect(r.card.height).toBe(300);
    });

    it("keeps the bottom edge (next to the selection) when placed above", () => {
      const p = positionPopup({
        selection: { x: 300, y: 900, width: 100, height: 20 },
        displays: single100,
        card,
      });
      const r = resizeCard(p, single100[0], 300, POPUP_INSETS);
      expect(r.card.y + r.card.height).toBe(p.card.y + p.card.height);
      expect(r.window.height).toBe(300 + POPUP_INSETS.top + POPUP_INSETS.bottom);
    });

    it("re-clamps into the work area when growing", () => {
      const p = positionPopup({
        selection: { x: 300, y: 790, width: 100, height: 20 },
        displays: single100,
        card,
      });
      const r = resizeCard(p, single100[0], 380);
      expect(r.card.y + r.card.height).toBeLessThanOrEqual(1032 - 8);
    });
  });
});
