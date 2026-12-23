import { bodyOf, requireUser, sameOrigin } from "../../../auth/handlers.ts";
import type { AccountStore } from "../../../auth/store.ts";
import { parseCartLimits, validQuantity, type CartAction, type CartService } from "../../../commerce/cart.ts";

const headers = { "Cache-Control": "private, no-store" };
const dishPattern = /^D[0-9]{4}$/;

function failure(status: number, code: string, reason: string) {
  return Response.json({ error: { code, reason } }, { status, headers });
}

async function parseAction(request: Request, dishId?: string): Promise<CartAction | null> {
  if (dishId !== undefined && !dishPattern.test(dishId)) return null;
  if (request.method === "GET") return { type: "read" };
  if (request.method === "DELETE") {
    if (request.body && (await request.text()).length) return null;
    return dishId ? { type: "remove", dishId } : { type: "clear" };
  }
  if (request.method === "PATCH" && dishId) {
    const data = await bodyOf(request, ["quantity"]);
    return data && validQuantity(data.quantity) ? { type: "set", dishId, quantity: data.quantity } : null;
  }
  if (request.method !== "POST") return null;
  const data = await bodyOf(request, [
    "dishId", "quantity", "budgetRupees", "budgetMode", "maxMinutes", "diet", "allergens"
  ]);
  if (!data || typeof data.dishId !== "string" || !dishPattern.test(data.dishId)) return null;
  const { quantity = 1 } = data;
  const limits = parseCartLimits(data);
  if (!limits || !validQuantity(quantity)) return null;
  return { type: "add", dishId: data.dishId, quantity, limits };
}

export async function handleCart(request: Request, store: AccountStore, run: CartService, dishId?: string) {
  try {
    const user = await requireUser(request, store);
    if (user instanceof Response) return user;
    if (request.method !== "GET" && !request.headers.has("authorization") && !sameOrigin(request)) {
      return failure(403, "INVALID_ORIGIN", "Edit the cart from Twiggy.");
    }
    const match = request.headers.get("if-match");
    if (match !== null && !/^"(0|[1-9][0-9]{0,9})"$/.test(match)) {
      return failure(400, "INVALID_VERSION", "Use the cart version in quotes.");
    }
    const version = match === null ? undefined : Number(match.slice(1, -1));
    const action = !new URL(request.url).search && await parseAction(request, dishId);
    if (!action) return failure(400, "INVALID_INPUT", "Check the dish ID, quantity and filters.");
    const { cart, error } = await run(user.id, action, version);
    let status = 200;
    if (error) {
      if (error.code === "STALE_CART") status = 412;
      else if (error.code === "NOT_FOUND" || error.code === "NOT_IN_CART") status = 404;
      else status = 409;
    }
    return Response.json({ cart, error }, { status, headers });
  } catch {
    return failure(503, "CART_UNAVAILABLE", "Could not verify your cart. Refresh it before trying again.");
  }
}
