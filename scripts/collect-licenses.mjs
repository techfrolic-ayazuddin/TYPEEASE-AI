import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "release/licenses");
mkdirSync(target, { recursive: true });
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const index = [];
for (const [folder, entry] of Object.entries(lock.packages)) {
  if (!folder || entry.dev) continue;
  const source = join(root, folder);
  if (!existsSync(source)) throw new Error(`Missing production dependency: ${folder}`);
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  const notices = readdirSync(source).filter((name) =>
    /^(licen[sc]e|copying|notice|ofl)(\.|$|-)/i.test(name),
  );
  if (!notices.length && manifest.name !== "lazy-val")
    throw new Error(`Missing license notice: ${manifest.name}`);
  const destination = join(target, folder.replaceAll("/", "__"));
  mkdirSync(destination, { recursive: true });
  for (const name of notices) copyFileSync(join(source, name), join(destination, name));
  if (!notices.length) {
    // Upstream lazy-val 1.0.5 ships an MIT declaration but no LICENSE text, including in its repository.
    // Preserve the actual declaration and author without inventing a copyright notice.
    copyFileSync(join(source, "package.json"), join(destination, "package.json"));
    writeFileSync(
      join(destination, "NOTICE.txt"),
      "lazy-val 1.0.5 declares MIT in its included package.json. Upstream does not supply a separate LICENSE file. Repository: https://github.com/develar/lazy-val\n",
    );
    notices.push("package.json", "NOTICE.txt");
  }
  index.push({
    name: manifest.name,
    version: manifest.version,
    license: manifest.license,
    notices: notices.map((name) => `${folder.replaceAll("/", "__")}/${name}`),
  });
}
// Match notices to the exact packages selected by the native publish.
const native = join(root, "release/native-win-x64");
const deps = JSON.parse(readFileSync(join(native, "TypeEase.Agent.deps.json"), "utf8"));
const cache = process.env.NUGET_PACKAGES || join(homedir(), ".nuget/packages");
for (const [identity, library] of Object.entries(deps.libraries)) {
  if (library.type === "project") continue;
  const relative = identity.replace(/^runtimepack\./, "").toLowerCase();
  const source = join(cache, relative);
  const names = readdirSync(source).filter((name) =>
    /^(licen[sc]e|third.party.notices|notice)(\.|$)/i.test(name),
  );
  if (!names.length) throw new Error(`Missing native license notice: ${identity}`);
  const destination = join(target, relative.replaceAll("/", "__"));
  mkdirSync(destination, { recursive: true });
  for (const name of names) copyFileSync(join(source, name), join(destination, name));
}
writeFileSync(join(target, "index.json"), JSON.stringify(index, null, 2) + "\n");
console.log(`Collected notices for ${index.length} production packages and the .NET runtime.`);
