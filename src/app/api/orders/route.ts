import { accounts } from "../../../lib/accounts.ts";
import { runTracking } from "../../../lib/orders.ts";
import { handleTracking } from "./tracking.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return handleTracking(request, accounts, runTracking);
}
