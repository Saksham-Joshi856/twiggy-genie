import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Preferences } from "../commerce/preferences.ts";
import { registerCatalogueTools, type McpCatalogueServices } from "./tools.ts";

export const MCP_SERVER_NAME = "twiggy-genie";
export const MCP_SERVER_VERSION = "0.1.0";

/**
 * Creates a fresh request-scoped MCP server instance with the two read-only
 * catalogue tools bound to the authenticated owner's saved profile.
 */
export function createMcpServer(profile: Preferences, services: McpCatalogueServices): McpServer {
  const server = new McpServer(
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
  registerCatalogueTools(server, profile, services);
  return server;
}
