import { z } from "zod";
import type { UpdateAction, UpdateState } from "../../shared/distribution";

const Version = z
  .string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
  .max(32)
  .refine((value) => value.split(".").every((part) => Number.isSafeInteger(Number(part))));
const Metadata = z.object({
  version: Version,
  files: z
    .array(
      z.object({
        url: z.string(),
        sha512: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
        size: z.number().int().positive(),
      }),
    )
    .length(1),
});
export interface ReleaseFile {
  version: string;
  name: string;
  sha512: string;
  size: number;
}
export function validateRelease(value: unknown, current: string): ReleaseFile {
  const info = Metadata.parse(value);
  const before = Version.parse(current).split(".").map(Number);
  const after = info.version.split(".").map(Number);
  const difference = after.findIndex((part, i) => part !== before[i]);
  if (difference < 0 || after[difference] <= before[difference]) throw new Error("Version must increase");
  const file = info.files[0];
  const name = `TypeEase-AI-Setup-${info.version}.exe`;
  // Never accept absolute URLs, arbitrary executables, traversal or web installers from metadata.
  if (file.url !== name) throw new Error("Unexpected installer");
  return { version: info.version, name, sha512: file.sha512, size: file.size };
}
export interface UpdateTransport {
  check(): Promise<unknown | null>;
  download(progress: (percent: number) => void): Promise<string>;
  cancel(): void;
  verify(path: string, file: ReleaseFile): Promise<boolean>;
  install(): void;
}
export class UpdateService {
  state: UpdateState;
  private file: ReleaseFile | null = null;
  private path: string | null = null;
  private generation = 0;
  private running = false;
  constructor(
    private readonly transport: UpdateTransport | null,
    private readonly currentVersion: string,
    private readonly busy: () => boolean,
    private readonly shutdown: () => Promise<void>,
    private readonly changed: (state: UpdateState) => void,
  ) {
    this.state = transport
      ? { phase: "idle", message: "Check for an update when you're ready." }
      : {
          phase: "disabled",
          message:
            "Updates are unavailable in this build. A signed release and approved update source are required.",
        };
  }
  private set(state: UpdateState): UpdateState {
    this.state = state;
    this.changed(state);
    return state;
  }
  async action(action: UpdateAction): Promise<UpdateState> {
    const transport = this.transport;
    if (!transport) return this.state;
    if (action === "cancel") {
      if (this.state.phase !== "downloading" && this.state.phase !== "checking") return this.state;
      this.generation++;
      transport.cancel();
      this.file = null;
      this.path = null;
      return this.set({ phase: "idle", message: "Update cancelled. Nothing was installed." });
    }
    if (this.running) return this.state;
    this.running = true;
    const generation = ++this.generation;
    try {
      if (action === "check") {
        this.file = null;
        this.path = null;
        this.set({ phase: "checking", message: "Checking for updates…" });
        const metadata = await transport.check();
        if (generation !== this.generation) return this.state;
        if (!metadata) return this.set({ phase: "current", message: "You're up to date." });
        this.file = validateRelease(metadata, this.currentVersion);
        return this.set({
          phase: "available",
          version: this.file.version,
          message: `Version ${this.file.version} is available.`,
        });
      }
      if (action === "download" && this.file && this.state.phase === "available") {
        const file = this.file;
        this.set({ phase: "downloading", version: file.version, percent: 0, message: "Downloading update…" });
        const path = await transport.download((percent) => {
          if (generation === this.generation && Number.isFinite(percent))
            this.set({ ...this.state, percent: Math.min(100, Math.max(0, percent)) });
        });
        if (generation !== this.generation) return this.state;
        if (!(await transport.verify(path, file))) throw new Error("Verification failed");
        if (generation !== this.generation) return this.state;
        this.path = path;
        return this.set({
          phase: "downloaded",
          version: file.version,
          message: "Update verified. Restart when you're ready.",
        });
      }
      if (action === "install" && this.file && this.path && this.state.phase === "downloaded") {
        if (this.busy())
          return this.set({ ...this.state, message: "Finish recording or writing before restarting." });
        if (!(await transport.verify(this.path, this.file))) throw new Error("Verification failed");
        if (generation !== this.generation) return this.state;
        if (this.busy())
          return this.set({ ...this.state, message: "Finish recording or writing before restarting." });
        this.set({ ...this.state, phase: "installing", message: "Saving and closing TypeEase AI…" });
        await this.shutdown();
        transport.install();
      }
      return this.state;
    } catch {
      if (generation !== this.generation) return this.state;
      this.path = null;
      this.file = null;
      return this.set({
        phase: "error",
        message:
          "Update could not be completed or verified. Nothing was installed. Check your connection and try again.",
      });
    } finally {
      this.running = false;
    }
  }
  dispose(): void {
    this.generation++;
    this.transport?.cancel();
  }
}
