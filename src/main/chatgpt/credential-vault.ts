/**
 * TypeEase AI - Encrypted storage for the ChatGPT sign-in, separate from the API keys.
 *
 * - Same Windows encryption as the API keys (Electron safeStorage, DPAPI) but its own file (`chatgpt-account.json`),
 *   so signing out can never touch a key, and removing a key can never touch the sign-in.
 * - Tokens, account details, client ID and host ID are all sealed. Outside the main process they do not exist.
 * - One write replaces everything about the account, so an access token can never be paired with an old refresh token.
 * - No plaintext fallback. Unreadable data is reported, not guessed at.
 * - The host ID is sealed too: a profile copied to another computer cannot pretend to be this one.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SecretCrypto } from "../storage/secret-store";
import { ChatGptError, NEW_CLIENT } from "./protocol";

const TokensSchema = z
  .object({
    access: z.string().min(1),
    refresh: z.string().min(1).optional(),
    /** Epoch milliseconds. */
    savedAt: z.number().int(),
    expiresAt: z.number().int(),
    scopes: z.array(z.string()),
  })
  .strict();

const AccountSchema = z
  .object({
    /** Issued by OpenAI at the first sign-in; reused for every later one. */
    clientId: z.string().min(1).refine((id) => id !== NEW_CLIENT),
    /** Verified `sub`. Absent while a first sign-in has registered but not finished. */
    subject: z.string().min(1).optional(),
    email: z.string().optional(),
    name: z.string().optional(),
    /** OpenAI ended the session, as opposed to the user signing out. */
    ended: z.boolean(),
    tokens: TokensSchema.nullable(),
  })
  .strict();

const HostSchema = z.string().regex(/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const Sealed = z.string().min(1).max(200_000);
const VaultFileSchema = z.object({ version: z.literal(1), host: Sealed, account: Sealed.optional() }).strict();

export type StoredTokens = z.infer<typeof TokensSchema>;
export type StoredAccount = z.infer<typeof AccountSchema>;
export type VaultFile = z.infer<typeof VaultFileSchema>;

export interface VaultPersistence {
  read(): unknown;
  /** Must replace the whole record at once. Null removes it. */
  write(file: VaultFile | null): void;
}

export type VaultContent =
  | { kind: "empty" }
  | { kind: "account"; account: StoredAccount }
  /** Windows encryption is not available now. The data is left alone. */
  | { kind: "locked" }
  /** Damaged, or encrypted by another Windows account. */
  | { kind: "unreadable" };

export class CredentialVault {
  constructor(
    private readonly crypto: SecretCrypto,
    private readonly persistence: VaultPersistence,
  ) {}

  get encryptionAvailable(): boolean {
    try {
      return this.crypto.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  load(): VaultContent {
    const file = this.file();
    if (file === undefined) return { kind: "unreadable" };
    if (!file?.account) return { kind: "empty" };
    if (!this.encryptionAvailable) return { kind: "locked" };
    const account = this.open(file.host, HostSchema) && this.open(file.account, AccountSchema);
    return account ? { kind: "account", account } : { kind: "unreadable" };
  }

  /** The permanent ID of this installation, created on first use. */
  hostId(): string {
    return this.host().id;
  }

  save(account: StoredAccount): void {
    this.write({ version: 1, host: this.host().sealed, account: this.seal(AccountSchema.parse(account)) });
  }

  /** Remove tokens, account details and registration. Works without encryption. The host ID stays. */
  clear(): void {
    const file = this.file();
    if (file === null || (file && !file.account)) return;
    this.write(file ? { version: 1, host: file.host } : null);
  }

  private host(): { id: string; sealed: string } {
    const file = this.file();
    this.requireEncryption();
    const known = file && this.open(file.host, HostSchema);
    if (known) return { id: known, sealed: file.host };
    // A registration belongs to one host, so an unreadable host ID also ends the registration.
    const id = `urn:uuid:${randomUUID()}`;
    const sealed = this.seal(id);
    this.write({ version: 1, host: sealed });
    return { id, sealed };
  }

  /** Null: nothing saved yet. Undefined: something is there, but it is not ours to understand. */
  private file(): VaultFile | null | undefined {
    let raw: unknown;
    try {
      raw = this.persistence.read();
    } catch {
      return undefined;
    }
    return raw === null || raw === undefined ? null : VaultFileSchema.safeParse(raw).data;
  }

  private seal(value: unknown): string {
    this.requireEncryption();
    try {
      return this.crypto.encryptString(JSON.stringify(value)).toString("base64");
    } catch {
      throw new ChatGptError("storage-failed");
    }
  }

  private open<T>(sealed: string, schema: z.ZodType<T>): T | undefined {
    try {
      return schema.safeParse(JSON.parse(this.crypto.decryptString(Buffer.from(sealed, "base64")))).data;
    } catch {
      return undefined;
    }
  }

  private requireEncryption(): void {
    if (!this.encryptionAvailable) throw new ChatGptError("encryption-unavailable");
  }

  private write(file: VaultFile | null): void {
    try {
      this.persistence.write(file);
    } catch {
      throw new ChatGptError("storage-failed");
    }
  }
}
