/** A callback owns its chord independently of recorder and native session lifetime. */
import type { VoiceGesture } from "../../shared/voice-ptt";
import type { VoiceDiagnosticTrace } from "./hold-diagnostics";

export class PhysicalHold {
  private owner?: { shortcut: string };
  private waiting = false;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pauses = new Set<"lock" | "sleep" | "shutdown">();
  private epoch = 0;

  constructor(
    private readonly sample: (shortcut: string) => Promise<VoiceGesture>,
    private readonly trace?: VoiceDiagnosticTrace,
  ) {}

  async claim(shortcut: string, callback?: number): Promise<boolean> {
    if (this.owner || this.pauses.size) {
      this.trace?.("controller-rejected", this.owner ? "hold-retained" : "paused", { callback });
      return false;
    }
    // Reserve synchronously, including while the very first helper request is pending.
    this.owner = { shortcut };
    const epoch = this.epoch;
    const state = await this.sample(shortcut).catch(() => "unknown");
    if (epoch === this.epoch && state === "held") return true;
    this.trace?.("controller-rejected", "keys-not-held", { callback });
    this.retire();
    return false;
  }

  // A rejected chord can keep auto-repeating after the active session ends.
  suppressUntilRelease(shortcut: string): void {
    if (!shortcut || this.owner || this.pauses.size) return;
    this.owner = { shortcut };
    this.retire();
  }

  retire(): void {
    if (!this.owner || this.waiting) return;
    this.waiting = true;
    this.trace?.("hold-retained");
    this.schedule();
  }

  pause(reason: "lock" | "sleep" | "shutdown"): void {
    this.pauses.add(reason);
    this.epoch++;
    clearTimeout(this.timer);
    if (reason === "shutdown") this.owner = undefined;
  }

  resume(reason: "lock" | "sleep"): void {
    if (this.pauses.delete(reason) && !this.pauses.size && this.waiting) this.schedule();
  }

  private schedule(delay = 0): void {
    const owner = this.owner;
    if (!owner || this.pauses.size) return;
    const epoch = this.epoch;
    this.timer = setTimeout(async () => {
      const result = await this.sample(owner.shortcut).catch(() => "unknown");
      if (epoch !== this.epoch || owner !== this.owner) return;
      if (result === "released") {
        this.owner = undefined;
        this.waiting = false;
        this.trace?.("hold-rearmed");
      } else {
        // Sampling frequency only. No timeout, error or reconnect can unlock a hold.
        this.schedule(result === "unknown" ? 250 : 32);
      }
    }, delay);
    this.timer.unref?.();
  }
}
