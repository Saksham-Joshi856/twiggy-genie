import { accounts } from "../../../../lib/accounts.ts";
import { runCart } from "../../../../lib/cart.ts";
import { handleCart } from "../handler.ts";

export function POST(request: Request) {
  return handleCart(request, accounts, runCart);
}
