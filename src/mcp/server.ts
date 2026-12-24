import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Identity } from "../auth/store.ts";
import {
  registerCartTools,
  registerCatalogueTools,
  registerCheckoutTools,
  registerOrderTools,
  type McpServices
} from "./tools.ts";

export const MCP_SERVER_NAME = "twiggy-genie";
export const MCP_SERVER_VERSION = "0.1.0";

/**
 * Creates a fresh request-scoped MCP server instance with catalogue tools bound
 * to the authenticated owner's saved profile, and cart, checkout and order tools
 * bound to the owner's trusted identity ID. No identity is kept in global mutable state.
 */
export function createMcpServer(
  identity: Pick<Identity, "id" | "profile">,
  services: McpServices
): McpServer {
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
  registerCatalogueTools(server, identity.profile, services);
  registerCartTools(server, identity, services);
  registerCheckoutTools(server, identity, services);
  registerOrderTools(server, identity, services);
  return server;
}
