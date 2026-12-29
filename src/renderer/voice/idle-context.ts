// One renderer-local, silent graph. Never cache a track, source, processor or
// port. A new attempt does not wait for a previous processor to drain.
let idle: AudioContext | undefined;
let pending: (() => void) | undefined;
const close = (context: AudioContext) => void context.close().catch(() => undefined);

export function disposeIdleContext() {
  pending?.();
  if (idle) close(idle);
  idle = undefined;
}
if (typeof window !== "undefined") window.addEventListener("pagehide", disposeIdleContext);

export function takeIdleContext() {
  pending?.();
  const context = idle;
  idle = undefined;
  if (context?.state === "suspended") return context;
  if (context) close(context);
  return undefined;
}

/** Caller has already stopped all tracks and disconnected both nodes.
 * On cancellation require positive confirmation of PCM disposal. On normal
 * completion the processor has transferred every buffer before sending final.
 */
export function retireContext(context: AudioContext, cancellation?: MessagePort) {
  disposeIdleContext();
  const abort = () => {
    if (pending !== abort) return;
    pending = undefined;
    clearTimeout(timeout);
    if (cancellation) {
      cancellation.onmessage = null;
      cancellation.close();
    }
    close(context);
  };
  const timeout = setTimeout(abort, 500);
  pending = abort;
  const suspend = async () => {
    if (cancellation) {
      cancellation.onmessage = null;
      cancellation.close();
      cancellation = undefined;
    }
    try {
      await context.suspend();
      if (pending !== abort) return;
      if (context.state !== "suspended") return abort();
      clearTimeout(timeout);
      pending = undefined;
      idle = context;
    } catch {
      abort();
    }
  };
  if (!cancellation) return void suspend();
  cancellation.onmessage = ({ data }) => {
    if (data.type === "cancelled") void suspend();
    else if (data.type === "file") data.file.audio.fill(0);
    else if (data.type !== "level") abort();
  };
  cancellation.postMessage("cancel");
}
