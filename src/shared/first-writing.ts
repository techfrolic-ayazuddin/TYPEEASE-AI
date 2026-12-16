/** Fixed guide input. No draft or output crosses into guide state. */
export const PRACTICE_SENTENCE = "Please send me the project report when it ready.";

export function completedPractice(edit: {
  appId: string;
  original: string;
  result: string;
  mode: string;
  action: string;
}): boolean {
  return (
    /^(notepad|notepad\.exe)$/i.test(edit.appId) &&
    edit.mode === "grammar" &&
    (edit.action === "copied" || edit.action === "applied") &&
    edit.original.trim() === PRACTICE_SENTENCE &&
    !!edit.result.trim() &&
    edit.result.trim() !== PRACTICE_SENTENCE
  );
}
