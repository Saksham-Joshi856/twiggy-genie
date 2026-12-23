import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { digest } from "../auth/credentials.ts";
import type { AccountStore, Identity } from "../auth/store.ts";

export type McpTokenKind = "PERSONAL" | "EVALUATION";

export type McpAuthContext = {
  identity: Identity;
  tokenKind: McpTokenKind;
  authInfo: AuthInfo;
};

const mcpResponseHeaders = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, Origin"
} as const;

const evalTokenPattern = /^eval_[\w-]{43}$/;
const personalTokenPattern = /^pat_[\w-]{43}$/;
const bearerHeaderPattern = /^Bearer ([^\s]+)$/i;

function unauthorized(challenge: string, message: string) {
  return Response.json(
    { error: { code: "INVALID_TOKEN", message } },
    {
      status: 401,
      headers: {
        ...mcpResponseHeaders,
        "WWW-Authenticate": challenge
      }
    }
  );
}

function authUnavailable() {
  return Response.json(
    {
      error: {
        code: "AUTH_UNAVAILABLE",
        message: "Authentication service unavailable. Please retry."
      }
    },
    {
      status: 503,
      headers: mcpResponseHeaders
    }
  );
}

function parseBearerToken(header: string): { token: string; tokenKind: McpTokenKind } | null {
  const match = bearerHeaderPattern.exec(header);
  if (!match) return null;
  const token = match[1];
  if (personalTokenPattern.test(token)) return { token, tokenKind: "PERSONAL" };
  if (evalTokenPattern.test(token)) return { token, tokenKind: "EVALUATION" };
  return null;
}

function isUnavailableAccountError(error: unknown) {
  return (
    error instanceof Error &&
    (error.message === "Missing account preferences" || error.message === "Missing delivery limit")
  );
}

/**
 * Authenticates an incoming /mcp request using a database-backed Bearer token
 * (`pat_` personal access token or `eval_` evaluation token). Fails closed and
 * never logs or stores raw bearer credentials.
 */
export async function authenticateMcpRequest(
  request: Request,
  store: AccountStore
): Promise<McpAuthContext | Response> {
  const authHeader = request.headers.get("authorization");
  if (authHeader === null) {
    return unauthorized("Bearer", "Bearer token required.");
  }

  // Reject browser view markers or malformed/unsupported credentials such as web_ tokens.
  if (request.headers.get("x-twiggy-view") !== null) {
    return unauthorized('Bearer error="invalid_token"', "Invalid bearer credentials.");
  }

  const parsed = parseBearerToken(authHeader);
  if (!parsed) {
    return unauthorized('Bearer error="invalid_token"', "Invalid bearer credentials.");
  }

  let resolved: Identity | null;
  try {
    resolved = await store.resolve(digest(parsed.token), parsed.tokenKind);
  } catch (error) {
    if (isUnavailableAccountError(error)) {
      return unauthorized('Bearer error="invalid_token"', "Account unavailable.");
    }
    return authUnavailable();
  }

  if (!resolved || !resolved.id || !resolved.profile) {
    return unauthorized('Bearer error="invalid_token"', "Invalid or expired bearer token.");
  }

  const authInfo: AuthInfo = {
    token: "",
    clientId: resolved.id,
    scopes: ["mcp:tools"],
    extra: {
      identity: resolved,
      tokenKind: parsed.tokenKind
    }
  };

  return {
    identity: resolved,
    tokenKind: parsed.tokenKind,
    authInfo
  };
}
