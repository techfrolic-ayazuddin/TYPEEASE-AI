/**
 * TypeEase AI - Encrypted storage for provider API keys (Bring Your Own Key), one key per provider.
 *
 * - Encrypted with Electron safeStorage (Windows: DPAPI, bound to the Windows user account).
 * - Persisted as base64 ciphertext in its own file (`secrets.json`, main process only), never in
 *   settings.json, never sent to a renderer. Renderers only get the masked form ("••••••••••••abcd").
 * - If OS encryption is unavailable, saving fails with a clear error: there is no plaintext fallback.
 * - Keys are decrypted only in the main process, when a request or connection test needs them.
 */
import { z } from "zod";

export interface SecretCrypto {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface StoredSecret {
  /** base64 of the safeStorage ciphertext */
  encrypted: string;
  /** Last 4 characters, for the masked display without decrypting. */
  hint: string;
  savedAt: number;
}

/** Keyed by provider id (e.g. "openai", "openrouter", "google"). */
export interface SecretPersistence {
  read(providerId: string): StoredSecret | null;
  write(providerId: string, secret: StoredSecret | null): void;
  /** Provider ids that currently have a stored key. */
  list(): string[];
}

/** A generic, provider-agnostic API-key shape (no scheme assumed). Providers may tighten it. */
export const GenericKeySchema = z
  .string()
  .trim()
  .min(8, "That API key looks too short.")
  .max(512, "That API key looks too long.")
  .regex(/^[\x21-\x7e]+$/, "An API key must not contain spaces or control characters.");

/** Back-compat: the Stage 5 OpenAI key validator (still used to validate sk- keys). */
export const ApiKeySchema = z
  .string()
  .trim()
  .min(20, "That doesn't look like an OpenAI API key.")
  .max(512, "That doesn't look like an OpenAI API key.")
  .regex(/^sk-[A-Za-z0-9_-]+$/, "OpenAI API keys start with sk- and contain no spaces.");

export const StoredSecretSchema = z
  .object({ encrypted: z.string().min(1).max(8192), hint: z.string().max(8), savedAt: z.number().int() })
  .strict();

export class SecretStoreError extends Error {
  constructor(
    readonly code: "encryption-unavailable" | "invalid-key" | "decrypt-failed",
    message: string,
  ) {
    super(message);
    this.name = "SecretStoreError";
  }
}

/** Masked display: 12 dots + the last 4 characters. Leaks nothing beyond the last 4. */
export function maskApiKey(hint: string): string {
  return `${"•".repeat(12)}${hint}`;
}

/** Optional per-provider key rule: a Zod schema and a human hint for the error. */
export interface KeyRule {
  schema: z.ZodType<string>;
  hint?: string;
}

export class SecretStore {
  constructor(
    private readonly crypto: SecretCrypto,
    private readonly persistence: SecretPersistence,
  ) {}

  get encryptionAvailable(): boolean {
    try {
      return this.crypto.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  hasKey(providerId: string): boolean {
    return this.stored(providerId) !== null;
  }

  /** Provider ids that currently have a stored key. */
  configuredProviders(): string[] {
    return this.persistence.list();
  }

  /** Masked display for a provider, or null when no key is saved. */
  masked(providerId: string): string | null {
    const stored = this.stored(providerId);
    return stored ? maskApiKey(stored.hint) : null;
  }

  /** Validate, encrypt and persist a provider's key. Throws SecretStoreError. Returns the masked form. */
  save(providerId: string, rawKey: string, rule: KeyRule = { schema: GenericKeySchema }): string {
    const parsed = rule.schema.safeParse(rawKey);
    if (!parsed.success) {
      throw new SecretStoreError(
        "invalid-key",
        rule.hint ?? parsed.error.issues[0]?.message ?? "Invalid API key.",
      );
    }
    if (!this.encryptionAvailable) {
      throw new SecretStoreError(
        "encryption-unavailable",
        "Windows encryption is not available, so the key was not saved. TypeEase AI never stores keys in plain text.",
      );
    }
    const key = parsed.data;
    const encrypted = this.crypto.encryptString(key).toString("base64");
    this.persistence.write(providerId, { encrypted, hint: key.slice(-4), savedAt: Date.now() });
    return maskApiKey(key.slice(-4));
  }

  /** Decrypt in the main process only. Null when no key is saved. */
  read(providerId: string): string | null {
    const stored = this.stored(providerId);
    if (!stored) return null;
    if (!this.encryptionAvailable) {
      throw new SecretStoreError("encryption-unavailable", "Windows encryption is not available.");
    }
    try {
      return this.crypto.decryptString(Buffer.from(stored.encrypted, "base64"));
    } catch {
      throw new SecretStoreError("decrypt-failed", "The saved key could not be decrypted. Enter it again.");
    }
  }

  remove(providerId: string): void {
    this.persistence.write(providerId, null);
  }

  private stored(providerId: string): StoredSecret | null {
    const value = this.persistence.read(providerId);
    const parsed = StoredSecretSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  }
}
