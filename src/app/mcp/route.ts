import { accounts } from "../../lib/accounts.ts";
import { runCart } from "../../lib/cart.ts";
import { runCheckout } from "../../lib/checkout.ts";
import { runTracking } from "../../lib/orders.ts";
import { getPrisma } from "../../lib/prisma.ts";
import { getMenu, searchRestaurants } from "../../lib/restaurants.ts";
import { handleMcpRequest } from "../../mcp/handler.ts";
import type { McpServices } from "../../mcp/tools.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Cover Neon connection/query timeouts (15 s) on cold serverless invocations.
export const maxDuration = 30;

// Resolve the database lazily per tool call. The caller's identity always comes
// from the authenticated MCP request, never from tool arguments.
const services: McpServices = {
  searchRestaurants: (profile, filters, options) => searchRestaurants(getPrisma(), profile, filters, options),
  getMenu: (profile, restaurantId) => getMenu(getPrisma(), profile, restaurantId),
  cart: runCart,
  checkout: runCheckout,
  tracking: runTracking
};

export function POST(request: Request) {
  return handleMcpRequest(request, accounts, services);
}

export { POST as GET, POST as DELETE, POST as PUT, POST as PATCH };
