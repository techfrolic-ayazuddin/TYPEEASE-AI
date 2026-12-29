/**
 * TypeEase AI - Pure window-bounds helpers (no Electron imports, unit tested).
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_WINDOW_SIZE = { width: 1100, height: 720 } as const;
export const MIN_WINDOW_SIZE = { width: 900, height: 600 } as const;

/** Minimum visible overlap (px) for saved bounds to be considered reachable. */
const MIN_VISIBLE = 120;

/** True when enough of `bounds` overlaps one of the work areas for the user to grab it. */
export function isBoundsVisible(bounds: Rect, workAreas: Rect[]): boolean {
  return workAreas.some((area) => {
    const overlapX = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
    const overlapY = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y);
    return overlapX >= MIN_VISIBLE && overlapY >= MIN_VISIBLE;
  });
}

/** Default window rect centred in a work area, clamped to fit. */
export function centeredBounds(workArea: Rect): Rect {
  const width = Math.min(DEFAULT_WINDOW_SIZE.width, Math.max(MIN_WINDOW_SIZE.width, workArea.width));
  const height = Math.min(DEFAULT_WINDOW_SIZE.height, Math.max(MIN_WINDOW_SIZE.height, workArea.height));
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
  };
}

/** Choose restored bounds if valid and visible; otherwise centre on the primary work area. */
export function resolveInitialBounds(saved: Rect | undefined, workAreas: Rect[], primary: Rect): Rect {
  if (
    saved &&
    [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite) &&
    saved.width >= MIN_WINDOW_SIZE.width &&
    saved.height >= MIN_WINDOW_SIZE.height &&
    isBoundsVisible(saved, workAreas)
  ) {
    return saved;
  }
  return centeredBounds(primary);
}

/** Keep the requested value for every side that still has the value Windows reported when the window opened. */
export function unchangedBounds(wanted: Rect, opened: Rect, now: Rect): Rect {
  const side = (key: keyof Rect) => (now[key] === opened[key] ? wanted[key] : now[key]);
  return { x: side("x"), y: side("y"), width: side("width"), height: side("height") };
}
