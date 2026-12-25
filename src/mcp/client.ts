import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { mcpToolToOpenAiTool, type McpToolDefinition } from "../llm/provider.ts";

export const REQUIRED_MCP_TOOLS = [
  "search_restaurants", "get_menu", "add_to_cart", "view_cart",
  "preview_order", "place_order", "track_order", "cancel_order"
] as const;

export const PERMITTED_CHAT_TOOLS = new Set<string>([
  "search_restaurants", "get_menu", "view_cart", "add_to_cart", "preview_order", "track_order"
]);

export const BLOCKED_CHAT_TOOLS = new Set<string>(["place_order", "cancel_order"]);

// The authenticated application approval path is separate from the LLM path.
export const APPROVAL_PERMITTED_TOOLS = new Set<string>(["place_order", "cancel_order", "track_order"]);

export class McpClientError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "McpClientError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function resolveMcpServerUrl(raw: string | URL | undefined, env?: Record<string, string | undefined>): URL {
  const source = raw ?? env?.MCP_SERVER_URL;
  const value = typeof source === "string" ? source.trim() : source?.href;
  if (!value) {
    throw new McpClientError("MCP_CONFIG_MISSING", "MCP_SERVER_URL is not set. Set it to the trusted MCP endpoint, for example http://127.0.0.1:3000/mcp.");
  }
  if (!URL.canParse(value)) {
    throw new McpClientError("MCP_CONFIG_INVALID", "MCP_SERVER_URL must be a valid URL.");
  }
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw new McpClientError("MCP_CONFIG_INVALID", "MCP_SERVER_URL must use HTTPS, or HTTP only for localhost.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new McpClientError("MCP_CONFIG_INVALID", "MCP_SERVER_URL must not contain credentials, a query string or a fragment.");
  }
  if (url.pathname !== "/mcp") {
    throw new McpClientError("MCP_CONFIG_INVALID", "MCP_SERVER_URL must point at the /mcp endpoint.");
  }
  return url;
}

export type McpDiscoveredTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type McpClient = {
  connect(signal?: AbortSignal): Promise<void>;
  listTools(signal?: AbortSignal): Promise<McpDiscoveredTool[]>;
  callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CallToolResult>;
  close(): Promise<void>;
};

function createTimedFetch(fetchImpl: typeof fetch, timeoutMs: number): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetchImpl(input, { ...init, signal });
  };
}

export function createMcpClient(options: {
  url: string | URL;
  token: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): McpClient {
  const url = resolveMcpServerUrl(options.url, undefined);
  const token = options.token;
  if (typeof token !== "string" || !/^(?:pat|eval)_[\w-]{43}$/.test(token)) {
    throw new McpClientError("MCP_AUTH_INVALID", "MCP client requires a valid pat_ or eval_ bearer token.");
  }
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new McpClientError("MCP_CONFIG_INVALID", "MCP client timeout must be between 1 and 120000 milliseconds.");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const client = new Client({ name: "twiggy-genie-chat", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: { authorization: "Bearer " + token },
      redirect: "error"
    },
    fetch: createTimedFetch(fetchImpl, timeoutMs)
  });
  let closed = false;
  return {
    connect: async (signal) => {
      try {
        await client.connect(transport, { timeout: timeoutMs, ...(signal ? { signal } : {}) });
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        if (/401|unauthorized|invalid token/i.test(message)) {
          throw new McpClientError("MCP_AUTH_FAILED", "MCP authentication failed for the delegated credential.");
        }
        throw new McpClientError("MCP_CONNECTION_FAILED", "Could not connect to the MCP server.");
      }
    },
    listTools: async (signal) => {
      try {
        const result = await client.listTools(undefined, { timeout: timeoutMs, ...(signal ? { signal } : {}) });
        return result.tools.map((tool) => ({
          name: tool.name,
          description: tool.description ?? "",
          inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        throw new McpClientError("MCP_TOOL_DISCOVERY_FAILED", "MCP tool discovery failed: " + message.slice(0, 200));
      }
    },
    callTool: async (name, args, signal) => {
      try {
        return (await client.callTool(
          { name, arguments: args },
          undefined,
          { timeout: timeoutMs, ...(signal ? { signal } : {}) }
        )) as CallToolResult;
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        throw new McpClientError("MCP_CALL_FAILED", "MCP tool call failed: " + message.slice(0, 200));
      }
    },
    close: async () => {
      if (closed) return;
      closed = true;
      try { await transport.close(); } catch { /* cleanup */ }
      try { await client.close(); } catch { /* cleanup */ }
    }
  };
}

export function validateDiscoveredTools(tools: readonly McpDiscoveredTool[]): void {
  const names = tools.map((tool) => tool.name);
  if (names.length !== REQUIRED_MCP_TOOLS.length) {
    throw new McpClientError("MCP_MISSING_TOOLS", "MCP server did not return all eight required tools.");
  }
  for (let index = 0; index < REQUIRED_MCP_TOOLS.length; index += 1) {
    if (!names.includes(REQUIRED_MCP_TOOLS[index])) {
      throw new McpClientError("MCP_MISSING_TOOLS", "MCP server is missing required tool " + REQUIRED_MCP_TOOLS[index] + ".");
    }
  }
  const extras = names.filter((name) => !(REQUIRED_MCP_TOOLS as readonly string[]).includes(name));
  if (extras.length > 0) {
    throw new McpClientError("MCP_UNEXPECTED_TOOLS", "MCP server returned unexpected tools: " + extras.join(", ") + ".");
  }
  for (const tool of tools) {
    if (typeof tool.description !== "string" || tool.description.trim().length === 0) {
      throw new McpClientError("MCP_INVALID_TOOL", "MCP tool " + tool.name + " is missing a description.");
    }
    if (!isRecord(tool.inputSchema) || tool.inputSchema.type !== "object") {
      throw new McpClientError("MCP_INVALID_TOOL", "MCP tool " + tool.name + " is missing an object input schema.");
    }
  }
}

export function toMcpToolDefinitions(tools: readonly McpDiscoveredTool[]): McpToolDefinition[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema
  }));
}

export function permittedToolDefinitions(tools: readonly McpDiscoveredTool[]): McpToolDefinition[] {
  return toMcpToolDefinitions(tools.filter((tool) => PERMITTED_CHAT_TOOLS.has(tool.name)));
}

export function assertToolPermitted(name: string): void {
  if (!PERMITTED_CHAT_TOOLS.has(name)) {
    throw new McpClientError("TOOL_NOT_PERMITTED", "Tool " + name + " is not permitted in this phase.");
  }
}

export function assertApprovalToolPermitted(name: string): void {
  if (!APPROVAL_PERMITTED_TOOLS.has(name)) {
    throw new McpClientError("TOOL_NOT_PERMITTED", "Tool " + name + " is not permitted for application approval.");
  }
}

// Re-export so callers can build OpenAI tools without duplicating schema logic.
export { mcpToolToOpenAiTool };
