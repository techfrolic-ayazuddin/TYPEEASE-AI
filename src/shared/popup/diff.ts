/**
 * TypeEase AI - Word-level diff for "Show changes" (pure, unit tested; runs in the popup renderer).
 *
 * Tokenization uses Intl.Segmenter (word granularity) where available, so Devanagari words keep their
 * combining marks (matras, virama), CJK text without spaces is still split into words, Arabic/Urdu (RTL) and
 * every other script segment correctly, and punctuation is its own token (so "task." → "task?" shows only
 * the punctuation change). Whitespace is attached to the preceding token and ignored when comparing, so a
 * re-wrapped line is not a change. Comparison is case-sensitive: "i" → "I" is a real fix and is shown.
 *
 * Algorithm: trim the common prefix/suffix, then an LCS over the middle (Uint16 table; very long middles
 * fall back to one removed + one added block). Each changed region is shown as the removed words followed
 * by the added words, which reads far better than interleaved single words.
 *
 * Invariant: joining the "same" and "added" parts reproduces the revised text exactly.
 */
export type DiffPart = { type: "same" | "added" | "removed"; text: string };

type WordSegmenter = { segment(input: string): Iterable<{ segment: string }> };

const segmenter: WordSegmenter | null =
  typeof Intl !== "undefined" && typeof (Intl as { Segmenter?: unknown }).Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

/** Fallback when Intl.Segmenter is unavailable: letter/number runs (with marks), whitespace, single symbols. */
const FALLBACK_PIECES = /[\p{L}\p{M}\p{N}_'’-]+|\s+|[^\s\p{L}\p{M}\p{N}_'’-]/gu;

function pieces(text: string): string[] {
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
  return text.match(FALLBACK_PIECES) ?? [];
}

/** Tokens = words and punctuation marks, each with its trailing whitespace. Joining them gives `text`. */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const piece of pieces(text)) {
    if (/^\s+$/u.test(piece) && tokens.length > 0) tokens[tokens.length - 1] += piece;
    else tokens.push(piece);
  }
  return tokens;
}

/** Whitespace (spaces, line breaks) does not make two tokens different. */
const keyOf = (token: string) => token.trim();

/** Tokens in a middle section above which the LCS table would be too large: show one coarse change. */
export const MAX_DIFF_TOKENS = 1500;

type Op = { type: DiffPart["type"]; text: string };

export function diffWords(original: string, revised: string, maxTokens = MAX_DIFF_TOKENS): DiffPart[] {
  const a = tokenize(original);
  const b = tokenize(revised);
  const ka = a.map(keyOf);
  const kb = b.map(keyOf);

  let start = 0;
  while (start < a.length && start < b.length && ka[start] === kb[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && ka[endA - 1] === kb[endB - 1]) {
    endA--;
    endB--;
  }

  const ops: Op[] = [];
  for (let i = 0; i < start; i++) ops.push({ type: "same", text: b[i] });

  const n = endA - start;
  const m = endB - start;
  if (n > maxTokens || m > maxTokens) {
    // Very long changed section: a coarse diff keeps the popup responsive.
    if (n > 0) ops.push({ type: "removed", text: a.slice(start, endA).join("") });
    if (m > 0) ops.push({ type: "added", text: b.slice(start, endB).join("") });
  } else if (n > 0 || m > 0) {
    // lcs[i][j] = LCS length of a[start+i..endA) and b[start+j..endB), flattened.
    const width = m + 1;
    const lcs = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] =
          ka[start + i] === kb[start + j]
            ? lcs[(i + 1) * width + j + 1] + 1
            : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (ka[start + i] === kb[start + j]) {
        ops.push({ type: "same", text: b[start + j] });
        i++;
        j++;
      } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
        ops.push({ type: "removed", text: a[start + i++] });
      } else {
        ops.push({ type: "added", text: b[start + j++] });
      }
    }
    while (i < n) ops.push({ type: "removed", text: a[start + i++] });
    while (j < m) ops.push({ type: "added", text: b[start + j++] });
  }

  for (let k = endB; k < b.length; k++) ops.push({ type: "same", text: b[k] });
  return groupRegions(ops);
}

/** Merge runs: each changed region becomes one removed part followed by one added part. */
function groupRegions(ops: Op[]): DiffPart[] {
  const parts: DiffPart[] = [];
  const pushSame = (text: string) => {
    const last = parts[parts.length - 1];
    if (last?.type === "same") last.text += text;
    else parts.push({ type: "same", text });
  };
  let k = 0;
  while (k < ops.length) {
    if (ops[k].type === "same") {
      pushSame(ops[k].text);
      k++;
      continue;
    }
    let removed = "";
    let added = "";
    while (k < ops.length && ops[k].type !== "same") {
      if (ops[k].type === "removed") removed += ops[k].text;
      else added += ops[k].text;
      k++;
    }
    // Before a replacement, drop the removed words' own trailing whitespace (the view puts a space between
    // the two) so a removed line break does not push the replacement onto a new line.
    if (removed) parts.push({ type: "removed", text: added ? removed.trimEnd() : removed });
    if (added) parts.push({ type: "added", text: added });
  }
  return parts;
}

/** Counts for an accessible summary ("3 words changed"). */
export function diffStats(parts: DiffPart[]): { added: number; removed: number } {
  const words = (text: string) => tokenize(text).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
  let added = 0;
  let removed = 0;
  for (const part of parts) {
    if (part.type === "added") added += words(part.text);
    else if (part.type === "removed") removed += words(part.text);
  }
  return { added, removed };
}
