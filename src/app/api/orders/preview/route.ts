import { accounts } from "../../../../lib/accounts.ts";
import { runCheckout } from "../../../../lib/checkout.ts";
import { handleCheckout } from "../handler.ts";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleCheckout(request, "preview", accounts, runCheckout);
}
