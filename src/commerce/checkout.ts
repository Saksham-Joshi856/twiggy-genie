import { isDeepStrictEqual } from "node:util";
import { cartView, type Draft } from "./cart.ts";
import type { Preferences } from "./preferences.ts";

export const previewLifetimeMs = 10 * 60 * 1000;

export type Approval = {
  confirmationId: string;
  idempotencyKey: string;
  approved: true;
  secondApprovalId?: string;
};

export type CheckoutAction =
  | { type: "preview"; cartVersion?: number }
  | ({ type: "place" } & Approval);

export function failure(code: string, reason: string, dishId?: string) {
  return { state: "rejected" as const, error: { code, reason, ...(dishId && { dishId }) } };
}

export function stale() {
  return failure("STALE_PREVIEW", "Your cart or delivery details changed. Review a new preview.");
}

export function expired() {
  return failure("PREVIEW_EXPIRED", "This preview expired. Review your cart again.");
}

// Calculate every term from current server records. No client prices or totals.
export function checkoutTerms(profile: Preferences, draft: Draft) {
  const cart = cartView(profile, draft);
  if (cart.problem) return { state: "rejected" as const, error: cart.problem };
  if (!cart.restaurant || !cart.items.length || cart.etaMinutes === null || !cart.confirmationsNeeded) {
    return failure("EMPTY_CART", "Add a dish before reviewing your order.");
  }
  const summary = {
    cartVersion: cart.version, restaurant: cart.restaurant, items: cart.items,
    totalPaise: cart.totalPaise, etaMinutes: cart.etaMinutes,
    deliveryAddress: profile.deliveryAddress, deliveryCity: profile.city,
    confirmationsNeeded: cart.confirmationsNeeded
  };
  return {
    state: "ready" as const, summary,
    snapshot: {
      ...summary, diet: cart.diet, allergens: cart.allergens, maxMinutes: cart.maxMinutes,
      budgetPaise: cart.budgetPaise, profileDiet: profile.diet, profileAllergens: profile.allergens,
      profileBudget: profile.budgetPaise, profileMinutes: profile.maxDeliveryMinutes
    }
  };
}

export type Summary = Extract<ReturnType<typeof checkoutTerms>, { state: "ready" }>["summary"];
export type Preview = Summary & { confirmationId: string; expiresAt: string };
export type Receipt = {
  id: string; status: string; totalPaise: number; etaMinutes: number; placedAt: string;
  deliveryCity: string; deliveryAddress: string;
};
export type CheckoutResult =
  | ReturnType<typeof failure>
  | { state: "preview"; preview: Preview }
  | { state: "confirm_again"; secondApprovalId: string }
  | { state: "placed"; order: Receipt; replayed: boolean };

export type CheckoutService = (owner: string, action: CheckoutAction) => Promise<CheckoutResult>;

type SavedPreview = {
  snapshot: unknown; cartVersion: number; expiresAt: Date; consumedAt: Date | null;
  confirmationsNeeded: number; confirmationsCompleted: number; secondApprovalId: string | null;
  idempotencyKeyHash: string | null;
};

// Repeating the first request can recover a lost prompt, never count as another yes.
export function approvalStep(saved: SavedPreview, keyHash: string, secondId: string | undefined, now: Date) {
  if (saved.idempotencyKeyHash !== null && saved.idempotencyKeyHash !== keyHash) {
    return failure("KEY_CONFLICT", "Use the original checkout key for this preview.");
  }
  if (saved.consumedAt) {
    if (saved.idempotencyKeyHash === keyHash && (secondId ?? null) === saved.secondApprovalId) {
      return { state: "replay" as const };
    }
    return failure("ALREADY_USED", "This preview has already been used.");
  }
  if (now >= saved.expiresAt) return expired();
  if (!saved.snapshot) return stale();
  if (saved.confirmationsNeeded === 2 && !secondId) return { state: "ask" as const };
  if (saved.confirmationsCompleted !== saved.confirmationsNeeded - 1 ||
      (secondId ?? null) !== saved.secondApprovalId) {
    return failure("INVALID_APPROVAL", "Use the approval requested by the latest preview.");
  }
  return { state: "submit" as const };
}

export function recheck(saved: SavedPreview, profile: Preferences, draft: Draft) {
  if (draft.version !== saved.cartVersion) return stale();
  const current = checkoutTerms(profile, draft);
  if (current.state === "rejected") return current;
  if (!isDeepStrictEqual(current.snapshot, saved.snapshot) ||
      current.summary.confirmationsNeeded !== saved.confirmationsNeeded) return stale();
  return current;
}
