import type { PttState } from "../../shared/voice-ptt";
import type { RecoveryAction } from "../../shared/recovery";
import { SegmentJob, type Finalized } from "./segment-job";

/** Main-side post-stop owner. Only the offline composition supplies finalized WAV files. */
export class RecoveryOverlay {
  private current?: SegmentJob;
  private closed = false;
  state: PttState = {
    session: "",
    phase: "idle",
    theme: "dark",
    deviceId: "",
    message: "",
    text: "",
    reduceMotion: false,
    feedbackSound: false,
  };
  constructor(private send: (state: PttState) => void) {}
  async start(
    session: string,
    claim: () => Finalized,
    settings: ConstructorParameters<typeof SegmentJob>[1],
    adapter: ConstructorParameters<typeof SegmentJob>[2],
    options: Omit<NonNullable<ConstructorParameters<typeof SegmentJob>[3]>, "show"> = {},
  ) {
    if (this.closed || this.current?.pending || session === this.state.session) return false;
    const job = new SegmentJob(session, settings, adapter, {
      ...options,
      show: (patch) => {
        if (this.current !== job || this.closed) return;
        this.state = { ...this.state, ...patch };
        this.send(this.state);
      },
    });
    this.current = job;
    try {
      return await job.run(claim);
    } catch {
      job.cancel();
      throw new Error("Recording unavailable");
    }
  }
  recover(action: RecoveryAction) {
    return this.current?.recover(action) ?? Promise.resolve(false);
  }
  reveal() {
    if (this.state.phase !== "review" || this.state.recovery?.busy) return null;
    const r = this.current?.read();
    return r?.original ? { original: r.marked, result: r.formatted ?? "" } : null;
  }
  async copy(original = false) {
    const job = this.current;
    if (!job) return false;
    const revision = job.view?.revision;
    const ok = await job.copy(this.state.session, original ? "original" : "formatted");
    if (ok && job === this.current && revision === job.view?.revision && !job.view?.gaps.length) job.cancel();
    return ok;
  }
  async report() {
    return false;
  }
  async lock() { return false; }
  async stop() {}
  cancel() {
    this.current?.cancel();
  }
  close() {
    this.closed = true;
    this.cancel();
    this.current = undefined;
    this.state = { ...this.state, phase: "cancelled", recovery: undefined };
  }
}
