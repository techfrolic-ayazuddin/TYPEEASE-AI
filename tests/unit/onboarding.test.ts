import { providerSetupLink, PROVIDER_LIST } from "../../src/main/ai/providers/registry";
import { describe, expect, it } from "vitest";
import { completedPractice, PRACTICE_SENTENCE } from "../../src/shared/first-writing";
import {
  advance,
  freshProfile,
  guideSchema,
  initialGuide,
  readGuide,
  taskStatus,
} from "../../src/renderer/main/screens/dashboard/guide";
import { accessSummary } from "../../src/renderer/main/screens/settings/sections/ai/access";
import type { AIState, ProviderStatus } from "../../src/shared/ai/providers";

it("permits only exact HTTPS setup pages from the registry", () => {
  for (const provider of PROVIDER_LIST) {
    const link = new URL(provider.docsUrl).href;
    expect(providerSetupLink(link)).toBe(provider.docsUrl);
    expect(providerSetupLink(link + "?extra=value")).toBeUndefined();
    expect(providerSetupLink(link + "#extra")).toBeUndefined();
  }
  expect(providerSetupLink("file:///example")).toBeUndefined();
  expect(providerSetupLink("https://platform.openai.com.example/api-keys")).toBeUndefined();
});

describe("setup progress", () => {
  const ai = { statuses: [{ configured: false }] } as AIState;
  it("opens for new profiles and stays optional for returning users", () => {
    expect(freshProfile(ai, false, false)).toBe(true);
    expect(initialGuide(false)).toMatchObject({ state: "open", step: 1 });
    expect(initialGuide(true).state).toBe("paused");
    expect(freshProfile(ai, true, false)).toBe(false);
    expect(freshProfile(ai, false, true)).toBe(false);
    expect(freshProfile({ statuses: [{ configured: true }] } as AIState, false, false)).toBe(false);
  });
  it("persists only markers and provider IDs", () => {
    const progress = { ...initialGuide(false), step: 6, provider: "openai", sample: true };
    const stored = JSON.stringify({
      ...progress,
      transcript: "discard",
      key: "fixture",
      draft: PRACTICE_SENTENCE,
    });
    expect(readGuide({ getItem: () => stored })).toEqual(progress);
    expect(guideSchema.safeParse({ ...progress, provider: "unknown" }).success).toBe(false);
  });
  it("recovers from invalid or inaccessible storage", () => {
    for (const s of ["{", "{}", JSON.stringify({ ...initialGuide(false), step: 9 })])
      expect(readGuide({ getItem: () => s })).toBeNull();
    expect(
      readGuide({
        getItem: () => {
          throw Error();
        },
      }),
    ).toBeNull();
  });
  it("skipping is reversible and the example cannot complete practice", () => {
    const g = advance({ ...initialGuide(false), step: 6, sample: true }, true);
    expect(taskStatus(g, 6, !!g.practiced)).toBe("Skipped");
    expect(taskStatus(g, 6, true)).toBe("Completed");
    expect(taskStatus(advance({ ...g, step: 6 }), 6, false)).toBe("Incomplete");
    expect(advance({ ...g, step: 8 }).step).toBe(8);
  });
});
describe("first writing edit", () => {
  const edit = {
    appId: "Notepad.exe",
    original: PRACTICE_SENTENCE,
    result: "Please send me the project report when it is ready.",
    action: "copied",
    mode: "grammar",
  };
  it("requires a changed result accepted in Notepad", () => {
    expect(completedPractice(edit)).toBe(true);
    expect(completedPractice({ ...edit, appId: "notepad", action: "applied" })).toBe(true);
  });
  it.each([
    { appId: "notepad.exe.other" },
    { result: " " },
    { result: PRACTICE_SENTENCE },
    { original: "The files is ready for review." },
    { mode: "improve" },
    { action: "failed" },
  ])("rejects %o", (patch) => expect(completedPractice({ ...edit, ...patch })).toBe(false));
});
describe("access feedback", () => {
  const s = {
    id: "custom",
    configured: true,
    connection: "connected",
    selectedModel: "model-a",
  } as ProviderStatus;
  it("does not equate a public list with access", () => {
    expect(accessSummary(s)).toContain("checked with your first request");
    expect(accessSummary({ ...s, verifiedModel: "model-b" })).toContain("checked with your first request");
    expect(accessSummary({ ...s, verifiedModel: "model-a" })).toContain("already answered a request");
  });
  it("prioritizes current failures and distinguishes a saved key", () => {
    expect(accessSummary({ ...s, connection: "untested" })).toContain("not yet tested");
    expect(accessSummary({ ...s, connection: "invalid" })).toContain("revoked");
    expect(accessSummary({ ...s, connection: "offline" })).toContain("Offline");
    for (const message of ["Insufficient balance", "Rate limited"])
      expect(accessSummary({ ...s, connection: "failed", message })).toBe(message);
  });
});
