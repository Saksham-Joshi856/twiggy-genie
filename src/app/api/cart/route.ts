import { accounts } from "../../../lib/accounts.ts";
import { runCart } from "../../../lib/cart.ts";
import { handleCart } from "./handler.ts";

export function GET(request: Request) {
  return handleCart(request, accounts, runCart);
}

export { GET as DELETE };
