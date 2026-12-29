/**
 * TypeEase AI - ID token validation (OpenID Connect Core 3.1.3.7) with Node's own cryptography.
 *
 * RS256 is the only algorithm OpenAI announces, so it is the only one accepted: the token never chooses.
 */
import { createPublicKey, verify, type JsonWebKeyInput } from "node:crypto";
import { z } from "zod";
import { ChatGptError } from "./protocol";

/** Allowed difference between this computer's clock and OpenAI's. */
const LEEWAY_S = 60;

export const SigningKeysSchema = z.object({ keys: z.array(z.record(z.string(), z.unknown())).max(50) });
export type SigningKeys = z.infer<typeof SigningKeysSchema>;

const HeaderSchema = z.object({ alg: z.literal("RS256"), kid: z.string().min(1), crit: z.undefined().optional() });
const ClaimsSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string()).min(1)]),
  azp: z.string().optional(),
  sub: z.string().min(1).max(255),
  exp: z.number(),
  iat: z.number(),
  nbf: z.number().optional(),
  nonce: z.string(),
  email: z.string().max(320).optional().catch(undefined),
  email_verified: z.boolean().optional().catch(undefined),
  name: z.string().max(200).optional().catch(undefined),
});

export interface VerifiedIdentity {
  subject: string;
  email?: string;
  name?: string;
}

function decode(part: string): unknown {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

function checkSignature(token: string, keys: SigningKeys): z.infer<typeof ClaimsSchema> {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => /^[\w-]+$/.test(part))) throw new Error("format");
  const header = HeaderSchema.parse(decode(parts[0]));
  const jwk = keys.keys.find(
    (key) =>
      key.kid === header.kid &&
      key.kty === "RSA" &&
      (key.use ?? "sig") === "sig" &&
      (key.alg ?? "RS256") === "RS256",
  );
  if (!jwk) throw new Error("key");
  const key = createPublicKey({ key: jwk as JsonWebKeyInput["key"], format: "jwk" });
  if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error("key size");
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  if (!verify("RSA-SHA256", signed, key, Buffer.from(parts[2], "base64url"))) throw new Error("signature");
  return ClaimsSchema.parse(decode(parts[1]));
}

export function verifyIdToken(
  token: string,
  keys: SigningKeys,
  expected: { issuer: string; clientId: string; nonce: string; now: number },
): VerifiedIdentity {
  let claims: z.infer<typeof ClaimsSchema>;
  try {
    claims = checkSignature(token, keys);
  } catch {
    throw new ChatGptError("identity-failed");
  }
  const audience = [claims.aud].flat();
  if (
    claims.iss !== expected.issuer ||
    claims.nonce !== expected.nonce ||
    !audience.includes(expected.clientId) ||
    (audience.length > 1 && !claims.azp) ||
    (claims.azp !== undefined && claims.azp !== expected.clientId)
  ) {
    throw new ChatGptError("identity-failed");
  }
  const now = expected.now / 1000;
  if (now >= claims.exp + LEEWAY_S || now < Math.max(claims.iat, claims.nbf ?? 0) - LEEWAY_S) {
    throw new ChatGptError("clock-wrong");
  }
  return {
    subject: claims.sub,
    // Only an address that OpenAI has verified is shown or sent back as a hint.
    email: (claims.email_verified && claims.email) || undefined,
    name: claims.name || undefined,
  };
}
