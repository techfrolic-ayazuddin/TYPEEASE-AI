/** Viewport placement for anchored menus, independent of ancestor overflow and zoom. */
export function menuPosition(
  anchor: { left: number; right: number; top: number; bottom: number },
  width: number,
  height: number,
  viewport: { width: number; height: number },
) {
  const margin = 8;
  const gap = 6;
  const below = Math.max(
    0,
    Math.min(viewport.height - margin * 2, viewport.height - anchor.bottom - gap - margin),
  );
  const above = Math.max(0, Math.min(viewport.height - margin * 2, anchor.top - gap - margin));
  const flip = below < height && above > below;
  const maxHeight = Math.min(360, flip ? above : below);
  const menuWidth = Math.min(width, Math.max(0, viewport.width - margin * 2));
  return {
    left: Math.max(margin, Math.min(anchor.right - menuWidth, viewport.width - menuWidth - margin)),
    top: Math.max(
      margin,
      Math.min(
        flip ? anchor.top - gap - Math.min(height, maxHeight) : anchor.bottom + gap,
        viewport.height - margin - Math.min(height, maxHeight),
      ),
    ),
    width: menuWidth,
    maxHeight,
  };
}
