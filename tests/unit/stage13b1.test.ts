/** Regressions for selected-list validation and actionable native veto messages. */
import { describe, expect, it } from "vitest";
import { selectedAppCandidate } from "../../src/shared/selected-app-candidate";
import { PolicyEngine } from "../../src/main/selection/policy-engine";
import { voiceTargetMessage } from "../../src/main/voice/target-message";

describe("Stage 13B.1 target and app picker regressions", () => {
  const rows = new PolicyEngine(
    () => ({}),
    () => ({ restrictToSelected: true, selectedApps: [] }),
  ).rows([]);
  it("allows normalized valid apps even when restriction currently excludes them", () => {
    expect(selectedAppCandidate(" Notepad.EXE ", [], rows, {})).toMatchObject({
      process: "notepad.exe",
      allowed: true,
    });
    expect(selectedAppCandidate("custom-editor.exe", [], rows, {}).allowed).toBe(true);
  });
  it.each(["", "notepad", "../word.exe", "C:\\word.exe", "bad\n.exe"])(
    "rejects invalid identity %j",
    (input) => {
      expect(selectedAppCandidate(input, [], rows, {}).allowed).toBe(false);
    },
  );
  it("rejects duplicate, locked, explicitly disabled and full-list additions", () => {
    expect(selectedAppCandidate("NOTEPAD.exe", ["notepad.exe"], rows, {}).allowed).toBe(false);
    expect(selectedAppCandidate("cmd.exe", [], rows, {}).allowed).toBe(false);
    expect(selectedAppCandidate("notepad.exe", [], rows, { "notepad.exe": "disabled" }).allowed).toBe(false);
    expect(selectedAppCandidate("notepad.exe", Array(100).fill("a.exe"), rows, {}).allowed).toBe(false);
  });
  it.each([
    "password-field",
    "password-status-unverified",
    "read-only-field",
    "editable-range-unverified",
    "accessibility-timeout",
    "target-changed",
    "released-or-target-changed",
    "unknown",
  ])("explains %s without automatic retry", (reason) => {
    expect(voiceTargetMessage(reason)).toContain("shortcut again");
    expect(voiceTargetMessage(reason)).not.toContain("Retry");
  });
  it("distinguishes unverified editor ownership from a focus change or release", () => {
    expect(voiceTargetMessage("target-changed")).toContain("could not confirm which text field");
    expect(voiceTargetMessage("released-or-target-changed")).toContain("released too early, or you moved to another field");
  });
  it("distinguishes an unreadable password flag from an explicit password field", () => {
    expect(voiceTargetMessage("password-status-unverified")).toContain("could not check whether this is a password field");
    expect(voiceTargetMessage("password-field")).toContain("is blocked in password fields");
  });
});
