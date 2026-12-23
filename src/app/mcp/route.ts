import { accounts } from "../../lib/accounts.ts";
import { getPrisma } from "../../lib/prisma.ts";
import { getMenu, searchRestaurants } from "../../lib/restaurants.ts";
import { handleMcpRequest } from "../../mcp/handler.ts";
import type { McpCatalogueServices } from "../../mcp/tools.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Resolve the database lazily per tool call. The caller's profile always comes
// from the authenticated MCP request, never from tool arguments.
const catalogue: McpCatalogueServices = {
  searchRestaurants: (profile, filters, options) => searchRestaurants(getPrisma(), profile, filters, options),
  getMenu: (profile, restaurantId) => getMenu(getPrisma(), profile, restaurantId)
};

export function POST(request: Request) {
  return handleMcpRequest(request, accounts, catalogue);
}

export { POST as GET, POST as DELETE, POST as PUT, POST as PATCH };
