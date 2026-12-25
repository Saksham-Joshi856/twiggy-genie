import type { ApprovalResult, ApprovalStage } from "../commerce/approvals.ts";

export const APPROVAL_STAGES: readonly ApprovalStage[] = [
  "awaiting_approval", "awaiting_second_approval", "placed", "cancellation_requested",
  "cancelled", "expired", "stale", "failed"
];

export type ApprovalAction = "approve" | "second";

export type ApprovalUiState = {
  pending: boolean;
  action: ApprovalAction | null;
  result: ApprovalResult | null;
  networkError: { code: string; message: string } | null;
};

export function emptyApprovalUiState(): ApprovalUiState {
  return { pending: false, action: null, result: null, networkError: null };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isStage = (value: unknown): value is ApprovalStage =>
  typeof value === "string" && (APPROVAL_STAGES as readonly string[]).includes(value);

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => !!value && typeof value === "object" && !Array.isArray(value);
const isStr = (value: unknown): value is string => typeof value === "string";
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function parseApprovalView(value: unknown) {
  if (!isObj(value)) return null;
  if (!isStr(value.approvalReference) || !/^apr_[\w-]{43}$/.test(value.approvalReference)) return null;
  if (value.kind !== "order" && value.kind !== "cancellation") return null;
  if (!isObj(value.restaurant) || !isStr(value.restaurant.restaurantId) || !isStr(value.restaurant.name)) return null;
  if (!Array.isArray(value.items)) return null;
  const items: { dishId: string; name: string; quantity: number; unitRupees: string; lineRupees: string }[] = [];
  for (const item of value.items) {
    if (!isObj(item) || !isStr(item.dishId) || !isStr(item.name) || !isNum(item.quantity) ||
        !isStr(item.unitRupees) || !isStr(item.lineRupees)) return null;
    items.push({
      dishId: item.dishId, name: item.name, quantity: item.quantity,
      unitRupees: item.unitRupees, lineRupees: item.lineRupees
    });
  }
  if (!isStr(value.totalRupees) || !isNum(value.etaMinutes) || !isStr(value.expiresAt)) return null;
  if (!(value.cartVersion === null || isNum(value.cartVersion))) return null;
  if (value.requiredApprovals !== 1 && value.requiredApprovals !== 2) return null;
  if (!isStage(value.currentStage)) return null;
  return {
    approvalReference: value.approvalReference,
    kind: value.kind as "order" | "cancellation",
    restaurant: { restaurantId: value.restaurant.restaurantId, name: value.restaurant.name },
    items,
    totalRupees: value.totalRupees,
    etaMinutes: value.etaMinutes,
    cartVersion: value.cartVersion as number | null,
    expiresAt: value.expiresAt,
    requiredApprovals: value.requiredApprovals as 1 | 2,
    currentStage: value.currentStage as ApprovalStage
  };
}

function parseReceipt(value: unknown) {
  if (!isObj(value)) return null;
  if (!isStr(value.orderId) || !UUID.test(value.orderId)) return null;
  if (!isStr(value.status) || !isStr(value.totalRupees) || !isNum(value.etaMinutes) || !isStr(value.placedAt)) return null;
  if (typeof value.replayed !== "boolean") return null;
  return {
    orderId: value.orderId, status: value.status, totalRupees: value.totalRupees,
    etaMinutes: value.etaMinutes, placedAt: value.placedAt, replayed: value.replayed
  };
}

function parseTrackedOrder(value: unknown) {
  if (!isObj(value)) return null;
  if (!isStr(value.orderId) || !UUID.test(value.orderId)) return null;
  if (!isStr(value.status)) return null;
  if (!(value.estimatedDeliveryAt === null || isStr(value.estimatedDeliveryAt))) return null;
  if (!isObj(value.restaurant) || !isStr(value.restaurant.restaurantId) || !isStr(value.restaurant.name)) return null;
  if (!Array.isArray(value.items)) return null;
  const items: { dishId: string; name: string; quantity: number; unitRupees: string; lineRupees: string }[] = [];
  for (const item of value.items) {
    if (!isObj(item) || !isStr(item.dishId) || !isStr(item.name) || !isNum(item.quantity) ||
        !isStr(item.unitRupees) || !isStr(item.lineRupees)) return null;
    items.push({
      dishId: item.dishId, name: item.name, quantity: item.quantity,
      unitRupees: item.unitRupees, lineRupees: item.lineRupees
    });
  }
  if (!isStr(value.totalRupees) || !isNum(value.etaMinutes) || !isStr(value.placedAt) ||
      typeof value.canCancel !== "boolean") return null;
  if (!Array.isArray(value.timeline)) return null;
  const timeline: { status: string; at: string | null }[] = [];
  for (const step of value.timeline) {
    if (!isObj(step) || !isStr(step.status) || !(step.at === null || isStr(step.at))) return null;
    timeline.push({ status: step.status, at: step.at });
  }
  return {
    orderId: value.orderId, status: value.status,
    estimatedDeliveryAt: value.estimatedDeliveryAt as string | null,
    timeline, restaurant: { restaurantId: value.restaurant.restaurantId, name: value.restaurant.name },
    items, totalRupees: value.totalRupees, etaMinutes: value.etaMinutes,
    placedAt: value.placedAt, canCancel: value.canCancel
  };
}

/** Validates a typed ApprovalResult response before it reaches UI state. */
export function parseApprovalResult(value: unknown): ApprovalResult | null {
  if (!isObj(value) || !isStage(value.state)) return null;
  const approval = value.approval === null ? null : parseApprovalView(value.approval);
  if (value.approval !== null && !approval) return null;
  const order = value.order === null ? null : parseReceipt(value.order);
  if (value.order !== null && !order) return null;
  const trackedOrder = value.trackedOrder === null ? null : parseTrackedOrder(value.trackedOrder);
  if (value.trackedOrder !== null && !trackedOrder) return null;
  if (typeof value.replayed !== "boolean") return null;
  let error: { code: string; reason: string } | null = null;
  if (value.error !== null) {
    if (!isObj(value.error) || !isStr(value.error.code) || !isStr(value.error.reason)) return null;
    error = { code: value.error.code, reason: value.error.reason };
  }
  return {
    state: value.state,
    approval,
    order,
    trackedOrder,
    replayed: value.replayed,
    error
  };
}

export function approvalRequestBody(action: ApprovalAction, reference: string): Record<string, unknown> {
  if (!/^apr_[\w-]{43}$/.test(reference)) throw new Error("Invalid approval reference.");
  return action === "second"
    ? { approvalReference: reference, confirmSecond: true }
    : { approvalReference: reference };
}

export function cancellationRequestBody(conversationId: string, orderId: string): { conversationId: string; orderId: string } {
  if (!UUID.test(conversationId) || !UUID.test(orderId)) throw new Error("Invalid cancellation request.");
  return { conversationId, orderId };
}

export type ApprovalViewState =
  | { kind: "unavailable"; message: string }
  | { kind: "ready"; action: "approve"; highValue: boolean; message: string }
  | { kind: "pending"; action: ApprovalAction }
  | { kind: "second"; message: string }
  | { kind: "uncertain"; action: ApprovalAction; message: string }
  | { kind: "placed"; receipt: NonNullable<ApprovalResult["order"]> }
  | { kind: "expired"; message: string }
  | { kind: "stale"; message: string }
  | { kind: "error"; code: string; message: string; action: ApprovalAction | null };

export type PreviewForApproval = {
  readyForApproval: boolean;
  problem: { code: string; reason: string } | null;
  confirmationsNeeded: 1 | 2;
  totalRupees: string;
  approvalReference: string | null;
  approvalStage: string | null;
  expiresAt: string;
};

const RETRYABLE_CODES = new Set(["APPROVAL_UNCERTAIN", "APPROVAL_UNAVAILABLE"]);

/**
 * Derives the visible approval action from real preview metadata and the last
 * server result. The first and second approvals are never merged: a 202 moves
 * the UI to a separate second-confirmation card. Stale/expired cards disable
 * approval and ask for a fresh preview. Uncertain outcomes retry the same action.
 */
export function approvalViewState(preview: PreviewForApproval | null, ui: ApprovalUiState | null): ApprovalViewState {
  if (!preview || !preview.readyForApproval || !preview.approvalReference) {
    return {
      kind: "unavailable",
      message: preview?.problem?.reason ?? "This preview is not ready for approval. No order has been placed."
    };
  }
  if (!ui) {
    return { kind: "ready", action: "approve", highValue: preview.confirmationsNeeded === 2, message: "" };
  }
  if (ui.pending) {
    const action = ui.action ?? "approve";
    return { kind: "pending", action };
  }
  if (ui.networkError) {
    return {
      kind: "uncertain",
      action: ui.action ?? "approve",
      message: ui.networkError.message || "The result is uncertain. Retry this same approval to check the outcome safely."
    };
  }
  const result = ui.result;
  if (!result) {
    return { kind: "ready", action: "approve", highValue: preview.confirmationsNeeded === 2, message: "" };
  }
  const code = result.error?.code;
  if (result.state === "placed" && result.order) {
    return { kind: "placed", receipt: result.order };
  }
  if (result.state === "expired") {
    return { kind: "expired", message: result.error?.reason ?? "This preview expired. Request a fresh preview." };
  }
  if (result.state === "stale") {
    return { kind: "stale", message: result.error?.reason ?? "This preview is no longer valid. Request a fresh preview." };
  }
  if (code && RETRYABLE_CODES.has(code)) {
    const action: ApprovalAction = ui.action ?? (result.state === "awaiting_second_approval" ? "second" : "approve");
    return {
      kind: "uncertain",
      action,
      message: result.error?.reason ?? "The result is uncertain. Retry this same approval to check the outcome safely."
    };
  }
  if (result.state === "awaiting_second_approval") {
    return {
      kind: "second",
      message: code ? (result.error?.reason ?? "The second approval could not be completed.") : ""
    };
  }
  if (result.state === "awaiting_approval") {
    if (code === "SECOND_APPROVAL_NOT_READY") {
      return { kind: "error", code, message: result.error?.reason ?? "Complete the first approval first.", action: "approve" };
    }
    if (!result.error) {
      return { kind: "ready", action: "approve", highValue: preview.confirmationsNeeded === 2, message: "" };
    }
    return { kind: "error", code: code ?? "APPROVAL_FAILED", message: result.error.reason, action: null };
  }
  if (result.state === "placed" && !result.order) {
    return { kind: "uncertain", action: ui.action ?? "approve", message: "The result could not be verified. Retry the same approval." };
  }
  return {
    kind: "error",
    code: code ?? "APPROVAL_FAILED",
    message: result.error?.reason ?? "This approval did not complete. Request a fresh preview if needed.",
    action: null
  };
}

export function isFreshPreviewRequired(kind: ApprovalViewState["kind"]): boolean {
  return kind === "expired" || kind === "stale";
}

export type CancellationUiState = {
  orderId: string;
  conversationId: string;
  pending: boolean;
  lastAction: "request" | "approve";
  result: ApprovalResult | null;
  networkError: { code: string; message: string } | null;
};

export type CancellationViewState =
  | { kind: "requesting" }
  | { kind: "confirm"; result: ApprovalResult; uncertain: boolean; message: string }
  | { kind: "pending" }
  | { kind: "cancelled"; result: ApprovalResult }
  | { kind: "blocked"; result: ApprovalResult; message: string }
  | { kind: "retry-request"; message: string }
  | { kind: "error"; message: string; retryRequest: boolean };

export function cancellationViewState(ui: CancellationUiState): CancellationViewState {
  if (ui.pending) {
    return ui.lastAction === "approve" ? { kind: "pending" } : { kind: "requesting" };
  }
  if (ui.networkError) {
    if (ui.lastAction === "approve" && ui.result?.approval) {
      return {
        kind: "confirm",
        result: ui.result,
        uncertain: true,
        message: ui.networkError.message
      };
    }
    return { kind: "retry-request", message: ui.networkError.message };
  }
  const result = ui.result;
  if (!result) return { kind: "requesting" };
  const code = result.error?.code;
  if (code === "TOO_LATE_TO_CANCEL") {
    return { kind: "blocked", result, message: result.error?.reason ?? "Cancellation closed when preparation started." };
  }
  if (code === "APPROVAL_UNCERTAIN" || code === "APPROVAL_UNAVAILABLE") {
    if (ui.lastAction === "approve" && result.approval) {
      return { kind: "confirm", result, uncertain: true, message: result.error?.reason ?? "The result is uncertain. Retry this same approval." };
    }
    return { kind: "retry-request", message: result.error?.reason ?? "Could not check this order. Try the cancellation request again." };
  }
  if (result.state === "cancelled") {
    return { kind: "cancelled", result };
  }
  if (result.state === "cancellation_requested" && result.approval) {
    return { kind: "confirm", result, uncertain: false, message: "" };
  }
  if (result.state === "expired" || result.state === "stale") {
    return { kind: "blocked", result, message: result.error?.reason ?? "This cancellation approval expired. Request a new one." };
  }
  if (result.state === "failed") {
    return {
      kind: "error",
      message: result.error?.reason ?? "The cancellation request did not complete. Request a new cancellation check if needed.",
      retryRequest: false
    };
  }
  return { kind: "error", message: result.error?.reason ?? "Cancellation did not complete.", retryRequest: false };
}

export function cancellationApprovalReference(result: ApprovalResult | null): string | null {
  const reference = result?.approval?.approvalReference ?? null;
  return reference && /^apr_[\w-]{43}$/.test(reference) ? reference : null;
}

/** Cancellation approvals are always single approvals and never include confirmSecond. */
export function cancellationApprovalRequestBody(reference: string): { approvalReference: string } {
  if (!/^apr_[\w-]{43}$/.test(reference)) throw new Error("Invalid approval reference.");
  return { approvalReference: reference };
}
