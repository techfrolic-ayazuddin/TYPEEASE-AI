/** B20: names people can read, one row per app, and no internal wording on screen. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ALL_ACTIONS, LANGUAGE_LABEL } from "../../src/shared/ai/types";
import { actionName, languageName, modeName } from "../../src/shared/ai/labels";
import type { AppMode } from "../../src/shared/types/helper";
import { PolicyEngine } from "../../src/main/selection/policy-engine";
import { voiceTargetMessage } from "../../src/main/voice/target-message";

describe("readable names", () => {
  it("never shows a stored language or action code", () => {
    for (const code of Object.keys(LANGUAGE_LABEL)) expect(languageName(code)).not.toBe(code);
    for (const { id } of ALL_ACTIONS) expect(modeName(id)).not.toBe(id);
    for (const id of ["summarize", "smart-reply", "explain", "custom-instructions", "transliterate"])
      expect(modeName(id)).toMatch(/^[A-Z]/);
  });

  it("has a name for a missing language and keeps codes it does not know", () => {
    expect(languageName(null)).toBe("Not detected");
    expect(languageName("unknown")).toBe("Not detected");
    expect(languageName("xx")).toBe("xx");
    expect(modeName("future-mode")).toBe("future-mode");
  });

  it("does not repeat the action name", () => {
    expect(actionName("improve", "Concise")).toBe("Improve · Concise");
    expect(actionName("improve", "Improve")).toBe("Improve");
    expect(actionName("improve", null)).toBe("Improve");
  });
});

describe("one row for each app", () => {
  const rows = (overrides: Record<string, AppMode>, seen: Array<[string, number]> = []) =>
    new PolicyEngine(() => overrides).rows(
      seen.map(([process, lastSeen]) => ({ process, name: "WhatsApp", lastSeen })),
    );

  it("lists WhatsApp once and names both programs", () => {
    const found = rows({}).filter((row) => row.name === "WhatsApp");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ process: "whatsapp.exe", also: ["whatsapp.root.exe"] });
  });

  it("shows the setting of the program that was used last", () => {
    const off = { "whatsapp.root.exe": "disabled" } as const;
    const only = (list: ReturnType<typeof rows>) => list.find((row) => row.process === "whatsapp.exe");
    expect(only(rows(off, [["whatsapp.root.exe", 5]]))).toMatchObject({ mode: "disabled", lastSeen: 5 });
    expect(only(rows(off, [["whatsapp.exe", 9], ["whatsapp.root.exe", 5]]))?.mode).not.toBe("disabled");
  });

  it("keeps every other name unique", () => {
    const names = rows({}).map((row) => row.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });
});

/** Text a person can see: string literals, template text and JSX text. Comments, imports and class names are not. */
function visibleText(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || (ts.isJsxAttribute(node) && node.name.getText() === "className")) return;
    if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.map((text) => text.replace(/\s+/g, " ").trim()).filter((text) => text.includes(" "));
}
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
  );

describe("wording on screen", () => {
  // Screens that exist only in development builds.
  const internal = /SelectionDebug|DesignPreview|design-preview|selection-debug|\.test\./;
  const texts = files("src/renderer")
    .filter((file) => !internal.test(file))
    .flatMap((file) => visibleText(file).map((text) => ({ file, text })));

  it.each([
    ["development stages", /\bstage \d/i],
    ["the helper program", /native helper|\bRPC\b|\bIPC\b/i],
    ["API protocol names", /Responses API|Messages API|Chat Completions|OpenAI-compatible/i],
    ["unfinished work", /coming soon|not implemented|physical evaluation|\bTODO\b/i],
    ["mechanical plurals", /\w\(s\)(?!\w)/],
  ])("does not mention %s", (_name, pattern) => {
    expect(texts.length).toBeGreaterThan(300);
    expect(texts.filter(({ text }) => pattern.test(text))).toEqual([]);
  });

  it("explains a refused recording without internal codes", () => {
    for (const reason of ["target-changed", "password-field", "other-input", "busy", "elevated-target", "x",
      "app-policy", "app-protected", "app-elevated", "own-window"])
      expect(voiceTargetMessage(reason)).not.toMatch(/native|validat|verif|UIA|session/i);
  });

  it("names the cause when an app does not allow voice typing", () => {
    expect(voiceTargetMessage("app-policy")).toContain("Settings → Apps");
    expect(voiceTargetMessage("app-protected")).toContain("password managers");
    expect(voiceTargetMessage("app-elevated")).toContain("administrator");
    expect(voiceTargetMessage("own-window")).toContain("another app");
  });
});
