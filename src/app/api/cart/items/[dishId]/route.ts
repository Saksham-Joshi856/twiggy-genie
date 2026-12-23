import { accounts } from "../../../../../lib/accounts.ts";
import { runCart } from "../../../../../lib/cart.ts";
import { handleCart } from "../../handler.ts";

export async function PATCH(request: Request, context: { params: Promise<{ dishId: string }> }) {
  const { dishId } = await context.params;
  return handleCart(request, accounts, runCart, dishId);
}

export { PATCH as DELETE };
