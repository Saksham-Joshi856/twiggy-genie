import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const MCP_SERVER_NAME = "twiggy-genie";
export const MCP_SERVER_VERSION = "0.1.0";

/**
 * Creates a fresh request-scoped MCP server instance with tool discovery
 * enabled. Phase 3.1 exposes no commerce tools yet.
 */
export function createMcpServer(): McpServer {
  return new McpServer(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION
    },
    {
      capabilities: {
        tools: {}
      }
    }
  );
}
