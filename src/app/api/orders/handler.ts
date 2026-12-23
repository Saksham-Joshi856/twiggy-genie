import { bodyOf, requireUser, sameOrigin } from "../../../auth/handlers.ts";
import type { AccountStore } from "../../../auth/store.ts";
import { failure, type CheckoutAction, type CheckoutService } from "../../../commerce/checkout.ts";

function respond(data: unknown, status: number) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function parse(request: Request, type: CheckoutAction["type"]): Promise<CheckoutAction | null> {
  if (request.method !== "POST" || new URL(request.url).search) return null;
  if (type === "preview") {
    const body = await bodyOf(request, ["cartVersion"]);
    if (!body) return null;
    const { cartVersion } = body;
    if (cartVersion === undefined) return { type };
    return typeof cartVersion === "number" && Number.isSafeInteger(cartVersion) && cartVersion >= 0
      ? { type, cartVersion } : null;
  }
  const body = await bodyOf(request, ["confirmationId", "approved", "idempotencyKey", "secondApprovalId"]);
  if (!body) return null;
  const { confirmationId, approved, idempotencyKey, secondApprovalId } = body;
  if (approved !== true || typeof confirmationId !== "string" || !/^ord_[\w-]{43}$/.test(confirmationId) ||
      typeof idempotencyKey !== "string" || !/^[\w.-]{8,128}$/.test(idempotencyKey)) return null;
  if (secondApprovalId !== undefined && (typeof secondApprovalId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(secondApprovalId))) return null;
  return { type, confirmationId, approved, idempotencyKey, secondApprovalId };
}

export async function handleCheckout(request: Request, type: CheckoutAction["type"],
  accounts: AccountStore, run: CheckoutService) {
  try {
    const user = await requireUser(request, accounts);
    if (user instanceof Response) return user;
    if (!request.headers.has("authorization") && !sameOrigin(request)) {
      return respond(failure("INVALID_ORIGIN", "Use the Twiggy checkout page."), 403);
    }
    const action = await parse(request, type);
    if (!action) return respond(failure("INVALID_INPUT", type === "preview"
      ? "Send an empty object or a cart version."
      : "Provide the confirmation ID, explicit approval and checkout key."), 400);
    const result = await run(user.id, action);
    if (result.state === "rejected") {
      const { code } = result.error;
      return respond(result, code === "INVALID_CONFIRMATION" ? 404 : code === "PREVIEW_EXPIRED" ? 410 : 409);
    }
    return respond(result, result.state === "confirm_again" ? 202 : 200);
  } catch {
    return respond(failure("CHECKOUT_UNAVAILABLE", "Could not verify checkout. Retry the same request."), 503);
  }
}
