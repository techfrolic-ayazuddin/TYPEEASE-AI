/**
 * TypeEase AI - Word-level diff for "Show Changes" (LCS over words, whitespace preserved). Pure.
 */
export type DiffPart = { type: "same" | "added" | "removed"; text: string };

/** Split into words with their trailing whitespace, so joining the parts reproduces the text. */
export function tokenize(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

const norm = (token: string) => token.trim().toLowerCase();

export function diffWords(original: string, revised: string, maxTokens = 600): DiffPart[] {
  const a = tokenize(original);
  const b = tokenize(revised);
  if (a.length > maxTokens || b.length > maxTokens) {
    // Very long selections: a coarse diff is enough and keeps the UI responsive.
    return [
      ...(original ? [{ type: "removed" as const, text: original }] : []),
      ...(revised ? [{ type: "added" as const, text: revised }] : []),
    ];
  }

  // LCS table on normalised words.
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = norm(a[i]) === norm(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const parts: DiffPart[] = [];
  const push = (type: DiffPart["type"], text: string) => {
    const last = parts[parts.length - 1];
    if (last && last.type === type) last.text += text;
    else parts.push({ type, text });
  };

  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (norm(a[i]) === norm(b[j])) {
      push("same", b[j]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push("removed", a[i++]);
    } else {
      push("added", b[j++]);
    }
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);
  return parts;
}
