import type { Diet } from "./food.ts";

export const APPROVAL_REFERENCE_PATTERN = /^apr_[\w-]{43}$/;
export const APPROVAL_LIFETIME_MS = 10 * 60 * 1000;

export type ApprovalStage =
  | "awaiting_approval"
  | "awaiting_second_approval"
  | "placed"
  | "cancellation_requested"
  | "cancelled"
  | "expired"
  | "stale"
  | "failed";

export type ApprovalKind = "order" | "cancellation";

export type ApprovalConstraints = {
  diet: Diet;
  excludedAllergens: string[];
  budgetPaise: number;
  budgetMode: "under" | "upTo";
  maxDeliveryMinutes: number | null;
};

export function approvalConstraints(effective: {
  diet: Diet;
  excludedAllergens: readonly string[];
  budgetPaise: number;
  budgetMode: "under" | "upTo";
  maxDeliveryMinutes: number | null;
}): ApprovalConstraints {
  return {
    diet: effective.diet,
    excludedAllergens: [...new Set(effective.excludedAllergens)].sort(),
    budgetPaise: effective.budgetPaise,
    budgetMode: effective.budgetMode,
    maxDeliveryMinutes: effective.maxDeliveryMinutes
  };
}

export function sameApprovalConstraints(a: ApprovalConstraints, b: ApprovalConstraints): boolean {
  return a.diet === b.diet &&
    a.budgetPaise === b.budgetPaise &&
    a.budgetMode === b.budgetMode &&
    a.maxDeliveryMinutes === b.maxDeliveryMinutes &&
    a.excludedAllergens.length === b.excludedAllergens.length &&
    a.excludedAllergens.every((tag) => b.excludedAllergens.includes(tag));
}

export type ApprovalItem = {
  dishId: string;
  name: string;
  quantity: number;
  unitRupees: string;
  lineRupees: string;
};

export type ApprovalRestaurant = { restaurantId: string; name: string };

export type ApprovalSnapshot = {
  restaurant: ApprovalRestaurant;
  items: ApprovalItem[];
  totalRupees: string;
  etaMinutes: number;
  cartVersion: number | null;
  expiresAt: string;
  requiredApprovals: 1 | 2;
};

export type ApprovalView = ApprovalSnapshot & {
  approvalReference: string;
  kind: ApprovalKind;
  currentStage: ApprovalStage;
};

export type ApprovalReceipt = {
  orderId: string;
  status: string;
  totalRupees: string;
  etaMinutes: number;
  placedAt: string;
  replayed: boolean;
};

export type ApprovalTrackedOrder = {
  orderId: string;
  status: string;
  estimatedDeliveryAt: string | null;
  timeline: { status: string; at: string | null }[];
  restaurant: ApprovalRestaurant;
  items: ApprovalItem[];
  totalRupees: string;
  etaMinutes: number;
  placedAt: string;
  canCancel: boolean;
};

export type ApprovalError = { code: string; reason: string };

export type ApprovalResult = {
  state: ApprovalStage;
  approval: ApprovalView | null;
  order: ApprovalReceipt | null;
  trackedOrder: ApprovalTrackedOrder | null;
  replayed: boolean;
  error: ApprovalError | null;
};

export type ApprovalOutcome = { status: number; result: ApprovalResult };

export function approvalView(
  reference: string,
  kind: ApprovalKind,
  snapshot: ApprovalSnapshot,
  stage: ApprovalStage
): ApprovalView {
  return {
    approvalReference: reference,
    kind,
    restaurant: { ...snapshot.restaurant },
    items: snapshot.items.map((item) => ({ ...item })),
    totalRupees: snapshot.totalRupees,
    etaMinutes: snapshot.etaMinutes,
    cartVersion: snapshot.cartVersion,
    expiresAt: snapshot.expiresAt,
    requiredApprovals: snapshot.requiredApprovals,
    currentStage: stage
  };
}

export function emptyApprovalResult(
  state: ApprovalStage,
  error: ApprovalError | null = null,
  extras: Partial<ApprovalResult> = {}
): ApprovalResult {
  return {
    state,
    approval: null,
    order: null,
    trackedOrder: null,
    replayed: false,
    error,
    ...extras
  };
}
