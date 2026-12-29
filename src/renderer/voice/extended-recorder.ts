import url from "./pcm-worklet.ts?worker&url";
import { retireContext, takeIdleContext } from "./idle-context";
import { captureFaults, rate, liveCapture } from "../../shared/capture-policy";
import type { CaptureFault } from "../../shared/capture-policy";
import type { Segment } from "../main/voice/pcm-capture";
import type { PttState, PttAPI } from "../../shared/voice-ptt";

export class ExtendedRecorder {
  private stream?: MediaStream;
  private context?: AudioContext;
  private source?: MediaStreamAudioSourceNode;
  private node?: AudioWorkletNode;
  private files: Segment[] = [];
  private cancelled = false;
  private stopping = false;
  private cursor = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private drain?: ReturnType<typeof setTimeout>;
  private readonly session;
  constructor(
    private state: PttState,
    private report: PttAPI["report"],
    private tick: (ms: number, level: number) => void,
  ) {
    this.session = state.session;
  }
  private halt() {
    if (!this.stream) return;
    for (const t of this.stream.getTracks()) {
      t.onended = t.onmute = null;
      t.stop();
    }
    this.stream = undefined;
    void this.report({ type: "tracks-ended", session: this.session }).catch(() => undefined);
  }
  private close(reason: "final" | "cancel" | "fault") {
    clearTimeout(this.timer);
    clearTimeout(this.drain);
    const context = this.context;
    const reuse = context?.state === "running" && !("startRendering" in context) &&
      (reason === "final" || (reason === "cancel" && !!this.timer && !this.stopping));
    this.context = undefined;
    if (context) context.onstatechange = null;
    this.halt();
    this.source?.disconnect();
    this.source = undefined;
    if (this.node) {
      this.node.onprocessorerror = this.node.port.onmessage = null;
      const port = this.node.port;
      this.node.disconnect();
      this.node = undefined;
      if (context && reuse && reason === "cancel") return retireContext(context, port);
      if (reason !== "final") port.postMessage("cancel");
      port.close();
    }
    if (context) {
      if (reuse) retireContext(context);
      else void context.close().catch(() => undefined);
    }
  }
  cancel() {
    this.discard("cancel");
  }
  private discard(reason: "cancel" | "fault") {
    this.cancelled = true;
    this.close(reason);
    for (const file of this.files) file.audio.fill(0);
    this.files = [];
  }
  /** `fault` names the lifecycle phase only. It never carries an exception message or audio details. */
  private fail(
    reason: "permission" | "recording" | "device" | "ended" | "muted" | "empty",
    fault?: CaptureFault,
  ) {
    if (this.cancelled) return;
    this.discard("fault");
    void this.report({ type: "error", session: this.session, reason, ...(fault && { fault }) }).catch(
      () => undefined,
    );
  }
  async start() {
    const { deviceId, session, minutes } = this.state;
    try {
      const seconds = minutes! * 60;
      const ready = takeIdleContext();
      const context = (this.context = ready ?? new AudioContext({
        sampleRate: rate,
        sinkId: { type: "none" },
      } as AudioContextOptions));
      // Each new processor establishes its own frame origin on this clock.
      if (!ready) {
        await context.suspend();
        if (this.cancelled) return;
        await context.audioWorklet.addModule(url);
      }
      if (this.cancelled) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, ...(deviceId && { deviceId: { exact: deviceId } }) },
        video: false,
      });
      if (this.cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      const [track] = stream.getAudioTracks();
      if (!track || track.readyState !== "live" || !track.enabled || track.muted) return this.fail("device");
      track.onended = () => this.fail("ended");
      track.onmute = () => this.fail("muted");
      if (!(await this.report({ type: "stream-ready", session })) || this.cancelled) return this.cancel();
      const node = (this.node = new AudioWorkletNode(context, "typeease-continuous", {
        channelCount: 1,
        channelCountMode: "explicit",
        outputChannelCount: [1],
        processorOptions: { session, seconds },
      }));
      node.onprocessorerror = () => this.fail("recording", "processor");
      let started = 0;
      node.port.onmessage = ({ data }) => {
        if (this.cancelled || this.node !== node) return;
        switch (data.type) {
          case "primed":
            if (this.stopping || this.source) return;
            if (track.readyState !== "live" || track.muted || !track.enabled) return this.fail("device");
            try {
              this.source = context.createMediaStreamSource(stream);
              this.source.connect(node);
            } catch {
              this.fail("recording", "connect");
            }
            break;
          case "ready":
            if (this.stopping || !this.source) return;
            started = performance.now();
            this.timer = setTimeout(() => this.limit(), seconds * 1000 + 500);
            void this.report({ type: "listening", session, ...(data.restarts && { restarts: data.restarts }) })
              .then((ok) => {
                if (!ok) this.cancel();
              })
              .catch(() => this.cancel());
            break;
          case "level":
            // Either the sample budget or the wall watchdog can end a recording.
            this.tick(
              Math.min(seconds * 1000, Math.max(data.elapsed, performance.now() - started)),
              data.level,
            );
            break;
          case "end":
            this.halt();
            if (data.limit) this.limit();
            break;
          case "fault":
            this.fail("recording", captureFaults.find((step) => step === data.step) ?? "processor");
            break;
          case "discontinuity":
            this.fail("recording", "unconfirmed-clock");
            break;
          case "empty":
            this.fail("empty");
            break;
          case "file":
            this.files.push(data.file);
            break;
          case "final":
            this.cursor = data.frames;
            this.close("final");
            if (this.stopping) void this.submit();
        }
      };
      node.connect(context.destination);
      await context.resume();
      if (!this.cancelled && this.stream && this.context === context)
        context.onstatechange = () => {
          if (this.context === context && context.state !== "running") this.fail("recording", "context");
        };
    } catch (error) {
      this.fail(
        error instanceof Error && ["NotAllowedError", "SecurityError"].includes(error.name)
          ? "permission"
          : "device",
      );
    }
  }
  private limit() {
    if (this.stopping || this.cancelled) return;
    this.stopInput();
    void this.report({ type: "limit", reason: "duration", session: this.session }).catch(() => this.cancel());
  }
  private stopInput() {
    this.node?.port.postMessage("stop");
    this.halt();
    if (!this.drain) this.drain = setTimeout(() => this.fail("recording", "drain"), liveCapture.drainMs);
  }
  stop() {
    if (this.cancelled || this.stopping) return;
    this.stopping = true;
    if (this.cursor) void this.submit();
    else this.stopInput();
  }
  private async submit() {
    const session = this.session;
    try {
      while (this.files.length) {
        if (this.cancelled) return;
        const file = this.files[0];
        const result = this.report({ type: "segment", session, file });
        file.audio.fill(0);
        this.files.shift(); // Never pin earlier WAVs while waiting for later IPC acknowledgements.
        if (!(await result)) return this.fail("recording");
      }
      if (!this.cancelled) await this.report({ type: "finalized", session, stopFrame: this.cursor });
    } catch {
      this.fail("recording");
    }
  }
}
