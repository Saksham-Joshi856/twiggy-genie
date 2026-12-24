import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { AccountStore } from "../auth/store.ts";
import { authenticateMcpRequest } from "./auth.ts";
import { createMcpServer } from "./server.ts";
import type { McpServices } from "./tools.ts";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, Origin"
} as const;

// Every tool call is a small JSON-RPC request. Keep the body cap well below the
// SDK default (4 MiB) so oversized or malformed payloads fail before parsing.
export const MAX_MCP_REQUEST_BYTES = 64 * 1024;

function jsonRpcError(
  status: number,
  code: number,
  message: string,
  extraHeaders?: Record<string, string>
) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code, message },
      id: null
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        ...privateHeaders,
        ...extraHeaders
      }
    }
  );
}

function withPrivateHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", privateHeaders["Cache-Control"]);
  headers.set("Vary", privateHeaders.Vary);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function expectedOriginFor(request: Request): string | null {
  const url = new URL(request.url);
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const protocol = forwardedProto === "http" || forwardedProto === "https"
    ? `${forwardedProto}:`
    : url.protocol;
  const host = request.headers.get("host")?.trim() || url.host;
  try {
    return new URL(`${protocol}//${host.toLowerCase()}`).origin;
  } catch {
    return null;
  }
}

/**
 * Validates the Origin header when present: non-browser clients without an
 * Origin header are permitted, while browser Origin headers must be valid
 * HTTP(S) origins matching the server's public origin.
 */
export function isAllowedMcpOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.origin !== origin
  ) {
    return false;
  }

  const expected = expectedOriginFor(request);
  return expected !== null && parsed.origin === expected;
}

async function closeQuietly(resource: { close(): Promise<void> }) {
  try {
    await resource.close();
  } catch {
    // Cleanup errors must not mask the protocol response or leak internals.
  }
}

/**
 * Handles stateless Streamable HTTP MCP requests with per-request server and
 * transport lifecycles, Origin validation, and Bearer token authentication.
 */
export async function handleMcpRequest(
  request: Request,
  store: AccountStore,
  services: McpServices
): Promise<Response> {
  if (!isAllowedMcpOrigin(request)) {
    return jsonRpcError(403, -32000, "Forbidden: Origin not allowed.");
  }

  const auth = await authenticateMcpRequest(request, store);
  if (auth instanceof Response) {
    return auth;
  }

  if (request.method !== "POST") {
    return jsonRpcError(405, -32000, "Method not allowed.", { Allow: "POST" });
  }

  const server = createMcpServer(auth.identity, services);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MAX_MCP_REQUEST_BYTES
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, { authInfo: auth.authInfo });
    return withPrivateHeaders(response);
  } catch {
    return jsonRpcError(500, -32603, "Internal error");
  } finally {
    await closeQuietly(transport);
    await closeQuietly(server);
  }
}
