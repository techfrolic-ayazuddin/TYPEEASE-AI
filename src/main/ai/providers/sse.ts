/**
 * TypeEase AI - Minimal Server-Sent Events reader for the fetch-based adapters (Gemini, Anthropic).
 * Yields one parsed event per `data:` payload. Aborting the fetch ends the stream.
 */
export interface SSEvent {
  event: string | null;
  data: string;
}

/** Read an SSE response body, yielding events as they arrive. The caller aborts via the fetch signal. */
export async function* readSSE(body: ReadableStream<Uint8Array>, maxBytes = Infinity, signal?: AbortSignal): AsyncGenerator<SSEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: Number.isFinite(maxBytes) });
  const cancel = () => void reader.cancel().catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  let bytes = 0;
  let buffer = "";
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("Stream size limit");
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      // Events are separated by a blank line (\n\n or \r\n\r\n).
      while ((sep = indexOfDoubleNewline(buffer)) !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep).replace(/^(\r?\n){2}/, "");
        const parsed = parseBlock(block);
        if (parsed) yield parsed;
      }
    }
    const tail = parseBlock(buffer + decoder.decode());
    if (tail) yield tail;
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (Number.isFinite(maxBytes)) cancel();
    reader.releaseLock();
  }
}

function indexOfDoubleNewline(s: string): number {
  const lf = s.indexOf("\n\n");
  const crlf = s.indexOf("\r\n\r\n");
  if (lf === -1) return crlf;
  if (crlf === -1) return lf;
  return Math.min(lf, crlf);
}

function parseBlock(block: string): SSEvent | null {
  let event: string | null = null;
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
  }
  if (dataLines.length === 0 && event === null) return null;
  return { event, data: dataLines.join("\n") };
}
