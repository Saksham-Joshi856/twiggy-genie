import { bodyOf, requireUser, sameOrigin } from "../../../auth/handlers.ts";
import type { AccountStore } from "../../../auth/store.ts";
import type { TrackingAction, TrackingService } from "../../../commerce/orders.ts";

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function handleTracking(request: Request, accounts: AccountStore, run: TrackingService, id?: string) {
  try {
    const user = await requireUser(request, accounts);
    if (user instanceof Response) return user;
    const query = new URL(request.url).searchParams;
    const invalid = () => respond({ error: { code: "INVALID_INPUT", reason: "Invalid order request." } }, 400);
    let action: TrackingAction;
    if (id === undefined) {
      const before = query.get("before");
      if (request.method !== "GET" || query.size !== (before === null ? 0 : 1) ||
          (before !== null && !uuid.test(before))) return invalid();
      action = { type: "history", before: before ?? undefined };
    } else {
      if (!uuid.test(id) || query.size) return invalid();
      if (request.method === "POST") {
        if (!request.headers.has("authorization") && !sameOrigin(request)) {
          return respond({ error: { code: "INVALID_ORIGIN", reason: "Use your Twiggy account." } }, 403);
        }
        if ((await bodyOf(request, ["confirmed"]))?.confirmed !== true) return invalid();
        action = { type: "cancel", id };
      } else if (request.method === "GET") action = { type: "track", id };
      else return invalid();
    }
    const result = await run(user.id, action);
    if (!result) return respond({ error: { code: "ORDER_NOT_FOUND", reason: "Order unavailable." } }, 404);
    if (action.type === "cancel" && "order" in result && result.order.status !== "CANCELLED") {
      return respond({ ...result, error: {
        code: "TOO_LATE_TO_CANCEL", reason: "Cancellation closed when preparation started."
      } }, 409);
    }
    return respond(result);
  } catch {
    return respond({ error: { code: "ORDERS_UNAVAILABLE", reason: "Couldn’t check orders. Try again." } }, 503);
  }
}
