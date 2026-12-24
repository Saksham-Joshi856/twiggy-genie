import { randomBytes } from "node:crypto";
import { digest } from "./credentials.ts";
import type { AccountStore, Identity } from "./store.ts";

export type DelegatedMcpCredential = {
  token: string;
  tokenId: string;
  expiresAt: Date;
};

export const DEFAULT_DELEGATED_MCP_LIFETIME_MS = 60_000;

/**
 * Mints a short-lived, owner-bound personal (pat_) MCP credential for an
 * already authenticated website user. The raw token is never logged and must
 * be revoked by the caller once the request finishes.
 */
export async function issueDelegatedMcpCredential(
  store: AccountStore,
  identity: Identity,
  lifetimeMs: number = DEFAULT_DELEGATED_MCP_LIFETIME_MS
): Promise<DelegatedMcpCredential> {
  if (!identity?.id) {
    throw new Error("Authenticated identity is required for MCP delegation.");
  }
  if (!Number.isSafeInteger(lifetimeMs) || lifetimeMs < 1000 || lifetimeMs > 300_000) {
    throw new Error("Delegated MCP credential lifetime must be between 1000 and 300000 milliseconds.");
  }
  const token = "pat_" + randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + lifetimeMs);
  const info = await store.createPersonal(identity.id, {
    kind: "PERSONAL",
    tokenHash: digest(token),
    expiresAt
  }, "Genie chat");
  return { token, tokenId: info.id, expiresAt };
}

export async function revokeDelegatedMcpCredential(
  store: AccountStore,
  identity: Identity,
  credential: DelegatedMcpCredential
): Promise<void> {
  try {
    await store.revokePersonal(identity.id, credential.tokenId);
  } catch {
    // Revocation failures must not mask the original request result; the
    // credential still expires shortly on its own.
  }
}
