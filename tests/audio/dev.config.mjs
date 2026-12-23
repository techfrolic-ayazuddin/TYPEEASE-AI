// Run with npm run dev -- --config tests/audio/dev.config.mjs. Never imported by a normal build.
import base from "../../electron.vite.config.ts";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const dir = mkdtempSync(join(tmpdir(), "typeease-extended-"));
process.env.TYPEEASE_USER_DATA_DIR = dir;
process.env.TYPEEASE_AI_PROVIDER = "mock";
delete process.env.TYPEEASE_VOICE_FIXTURE;
writeFileSync(
  join(dir, "settings.json"),
  JSON.stringify({
    version: 5,
    selection: { enabled: false, hotkeyEnabled: false },
    voice: { enabled: true, shortcut: "", handsFreeShortcut: "" },
  }),
);
base.main.plugins.push({
  name: "isolated-voice-test",
  enforce: "pre",
  transform(code, id) {
    if (!id.replaceAll("\\", "/").endsWith("/src/main/index.ts")) return;
    const start = "supervisor.start();";
    const real = /new FileTranscriber\(id => secrets[^\n]+?init\)\)/g;
    if (code.match(real)?.length !== 2 || !code.includes(start)) throw Error("Unexpected test wiring");
    return (
      'import { probe, mockSpeech } from "../../tests/audio/dev-probe.mjs";\n' +
      code
        .replace(real, 'new FileTranscriber(()=> "test-only", mockSpeech)')
        .replace(start, start + " void probe(mainWindow,supervisor,ptt,getSettings);")
    );
  },
});
export default base;
