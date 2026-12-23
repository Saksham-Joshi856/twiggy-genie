import { accounts } from "../../../../../lib/accounts.ts";
import { runTracking } from "../../../../../lib/orders.ts";
import { handleTracking } from "../../tracking.ts";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ orderId: string }> }) {
  return handleTracking(request, accounts, runTracking, (await context.params).orderId);
}
