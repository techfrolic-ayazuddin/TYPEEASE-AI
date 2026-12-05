import { describe, expect, it } from "vitest";
import { BUTTON_WINDOW, containsPoint, placeButton } from "../../src/main/selection/placement";

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

describe("placeButton", () => {
  it("places the button just below the selection, near where the pointer ended", () => {
    const p = placeButton({ x: 600, y: 410 }, { x: 400, y: 400, width: 300, height: 20 }, workArea);
    expect(p.y).toBe(426);
    expect(p.x).toBeLessThan(600);
    expect(p.x).toBeGreaterThan(600 - 40);
  });

  it("flips above the selection near the bottom of the screen", () => {
    const p = placeButton({ x: 600, y: 1020 }, { x: 400, y: 1010, width: 300, height: 20 }, workArea);
    expect(p.y + BUTTON_WINDOW.height).toBeLessThanOrEqual(1010);
  });

  it("uses the pointer when no selection rectangle is known", () => {
    expect(placeButton({ x: 300, y: 300 }, null, workArea).y).toBe(318);
  });

  it("stays inside the work area horizontally (multi-monitor offsets included)", () => {
    const right = { x: 1920, y: 0, width: 1280, height: 1000 };
    const p = placeButton({ x: 3195, y: 500 }, null, right);
    expect(p.x + BUTTON_WINDOW.width).toBeLessThanOrEqual(right.x + right.width);
    expect(placeButton({ x: 1925, y: 500 }, null, right).x).toBeGreaterThanOrEqual(1920);
  });
});

describe("containsPoint", () => {
  it("is inclusive of the top-left edge and exclusive of the bottom-right", () => {
    const r = { x: 10, y: 10, width: 100, height: 40 };
    expect(containsPoint(r, { x: 10, y: 10 })).toBe(true);
    expect(containsPoint(r, { x: 109, y: 49 })).toBe(true);
    expect(containsPoint(r, { x: 110, y: 20 })).toBe(false);
    expect(containsPoint(r, { x: 50, y: 5 })).toBe(false);
  });
});
