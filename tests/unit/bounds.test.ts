import { describe, expect, it } from "vitest";
import {
  DEFAULT_WINDOW_SIZE,
  MIN_WINDOW_SIZE,
  centeredBounds,
  isBoundsVisible,
  resolveInitialBounds,
} from "../../src/main/app/bounds";

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const secondary = { x: 1920, y: 0, width: 1280, height: 1000 };

describe("window bounds", () => {
  it("uses the 1100 x 720 default and a 900 x 600 minimum", () => {
    expect(DEFAULT_WINDOW_SIZE).toEqual({ width: 1100, height: 720 });
    expect(MIN_WINDOW_SIZE).toEqual({ width: 900, height: 600 });
  });

  it("centres the default window on the work area", () => {
    expect(centeredBounds(primary)).toEqual({ x: 410, y: 160, width: 1100, height: 720 });
  });

  it("never centres smaller than the minimum size on tiny screens", () => {
    const small = centeredBounds({ x: 0, y: 0, width: 800, height: 560 });
    expect(small.width).toBe(900);
    expect(small.height).toBe(600);
  });

  it("detects windows that are reachable on any display", () => {
    expect(isBoundsVisible({ x: 2000, y: 100, width: 1100, height: 720 }, [primary, secondary])).toBe(true);
    expect(isBoundsVisible({ x: 5000, y: 100, width: 1100, height: 720 }, [primary, secondary])).toBe(false);
    // Only a 50px sliver visible: treat as lost.
    expect(isBoundsVisible({ x: 1870, y: 100, width: 1100, height: 720 }, [primary])).toBe(false);
  });

  it("restores saved bounds only when valid and visible", () => {
    const saved = { x: 100, y: 80, width: 1200, height: 800 };
    expect(resolveInitialBounds(saved, [primary], primary)).toEqual(saved);
    expect(resolveInitialBounds({ ...saved, x: 9000 }, [primary], primary)).toEqual(centeredBounds(primary));
    expect(resolveInitialBounds({ ...saved, width: 400 }, [primary], primary)).toEqual(
      centeredBounds(primary),
    );
    expect(resolveInitialBounds({ ...saved, height: Number.NaN }, [primary], primary)).toEqual(
      centeredBounds(primary),
    );
    expect(resolveInitialBounds(undefined, [primary], primary)).toEqual(centeredBounds(primary));
  });
});
