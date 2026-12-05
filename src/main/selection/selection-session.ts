/**
 * TypeEase AI - Tracks the active selection session (one Improve button at a time) and de-duplicates
 * selection events by window + fingerprint. Pure and unit tested.
 */
export const DUPLICATE_WINDOW_MS = 2_000;

export interface SelectionSession {
  id: number;
  windowHandle: string;
  processId: number;
  fingerprint: string;
  startedAt: number;
}

export type OfferDecision = "show" | "duplicate" | "same-session";

export class SessionTracker {
  private active: SelectionSession | null = null;
  private recent = new Map<string, number>();
  private nextId = 1;

  get current(): SelectionSession | null {
    return this.active;
  }

  /** Decide what to do with a new selection.available event. */
  offer(
    event: { windowHandle: string; processId: number; fingerprint: string },
    now: number,
    buttonVisible: boolean,
  ): OfferDecision {
    const key = `${event.windowHandle}:${event.fingerprint}`;
    for (const [k, at] of this.recent) if (now - at >= DUPLICATE_WINDOW_MS) this.recent.delete(k);

    const active = this.active;
    if (
      active &&
      buttonVisible &&
      active.windowHandle === event.windowHandle &&
      active.fingerprint === event.fingerprint
    ) {
      this.recent.set(key, now);
      return "same-session"; // The button already shows this selection: keep it, don't re-create.
    }
    if (this.recent.has(key)) {
      this.recent.set(key, now);
      return "duplicate";
    }
    this.recent.set(key, now);
    this.active = { id: this.nextId++, ...event, startedAt: now };
    return "show";
  }

  /** The foreground window changed: the session is stale unless it is the same window. */
  isStaleFor(windowHandle: string): boolean {
    return this.active !== null && this.active.windowHandle !== windowHandle;
  }

  end(): void {
    this.active = null;
  }

  /** After a capture the same text may be offered again (e.g. the user improves it twice). */
  forget(): void {
    this.active = null;
    this.recent.clear();
  }
}
