/**
 * TypeEase AI - Persistence for encrypted provider keys: its own electron-store file (`secrets.json` in the
 * user-data folder), separate from settings.json and never exposed through IPC. Holds ciphertext only,
 * keyed by provider id. Migrates the Stage 5 single `openaiApiKey` entry to `keys.openai` on first read.
 */
import Store from "electron-store";
import type { SecretPersistence, StoredSecret } from "./secret-store";

interface SecretsFile {
  /** Stage 5 single-key layout (migrated away on first access). */
  openaiApiKey?: StoredSecret;
  /** Stage 7 multi-provider layout: provider id -> ciphertext. */
  keys?: Record<string, StoredSecret>;
}

let store: Store<SecretsFile> | null = null;

/** Created lazily so the userData path (and TYPEEASE_USER_DATA_DIR in development) is final. */
function secretsStore(): Store<SecretsFile> {
  if (!store) {
    store = new Store<SecretsFile>({ name: "secrets", clearInvalidConfig: true });
    migrate(store);
  }
  return store;
}

/** Move a Stage 5 `openaiApiKey` into `keys.openai` once, without losing it. */
function migrate(s: Store<SecretsFile>): void {
  const legacy = s.get("openaiApiKey");
  if (!legacy) return;
  const keys = s.get("keys") ?? {};
  if (!keys.openai) {
    keys.openai = legacy;
    s.set("keys", keys);
  }
  s.delete("openaiApiKey");
}

export const electronSecretPersistence: SecretPersistence = {
  read: (providerId) => secretsStore().get("keys")?.[providerId] ?? null,
  write: (providerId, secret) => {
    const keys = { ...(secretsStore().get("keys") ?? {}) };
    if (secret) keys[providerId] = secret;
    else delete keys[providerId];
    secretsStore().set("keys", keys);
  },
  list: () => Object.keys(secretsStore().get("keys") ?? {}),
};
