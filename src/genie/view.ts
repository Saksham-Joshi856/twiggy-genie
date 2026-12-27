import type { Preferences } from "../commerce/preferences.ts";
import type { ChatTurn, GenieState, ToolActivity } from "./conversation.ts";
import { constraintChips, statusLabel, type ConstraintChip, type EffectiveConstraints } from "./display.ts";

/**
 * Human labels for real tool events. Pending and completed wording come from
 * the actual event state; nothing here invents progress.
 */
const stepLabels: Record<string, readonly [string, string, string]> = {
  search_restaurants: ["Searching restaurants", "Searched restaurants", "Restaurant search failed"],
  get_menu: ["Reading the menu", "Read the menu", "Menu read failed"],
  view_cart: ["Checking the shared cart", "Checked the shared cart", "Cart check failed"],
  add_to_cart: ["Updating the cart", "Updated the cart", "Cart update failed"],
  preview_order: ["Preparing an order preview", "Prepared an order preview", "Order preview failed"],
  track_order: ["Checking order status", "Checked order status", "Order status check failed"]
};

export function toolStepLabel(tool: string, status: ToolActivity["status"]): string {
  const labels = stepLabels[tool];
  if (labels) return status === "pending" ? labels[0] : status === "completed" ? labels[1] : labels[2];
  const base = tool.replace(/_/g, " ").slice(0, 40);
  return status === "pending" ? base + "…" : base;
}

/** The most recent effective constraints reported by the server for this conversation. */
export function latestTurnConstraints(state: GenieState): EffectiveConstraints | null {
  for (let index = state.turns.length - 1; index >= 0; index -= 1) {
    if (state.turns[index].constraints) return state.turns[index].constraints;
  }
  return null;
}

/** Chips for the active conversation, each marked as saved profile or this chat. */
export function conversationConstraintChips(
  state: GenieState,
  saved?: Partial<Preferences> | null
): ConstraintChip[] {
  const constraints = latestTurnConstraints(state);
  return constraints ? constraintChips(constraints, saved) : [];
}

export type OrderSummary = {
  kind: "preview" | "placed" | "tracking";
  restaurant: string;
  totalRupees: string;
  etaMinutes: number;
  status: string;
  approvalsNeeded: 1 | 2 | null;
};

/**
 * Read-only summary for the right panel. It never exposes an approval action;
 * approvals stay in the conversation card that owns the server contract.
 */
export function currentOrderSummary(state: GenieState): OrderSummary | null {
  for (let index = state.turns.length - 1; index >= 0; index -= 1) {
    const turn: ChatTurn = state.turns[index];
    const placed = turn.approval.result?.order;
    if (placed) {
      return {
        kind: "placed",
        restaurant: turn.preview?.restaurant.name ?? "",
        totalRupees: placed.totalRupees,
        etaMinutes: placed.etaMinutes,
        status: statusLabel(placed.status),
        approvalsNeeded: turn.preview?.confirmationsNeeded ?? null
      };
    }
    if (turn.preview) {
      const result = turn.approval.result;
      const status = result?.state === "awaiting_second_approval" ? "Waiting for second approval"
        : result?.state === "expired" ? "Preview expired"
          : result?.state === "stale" ? "Preview stale"
            : !turn.preview.readyForApproval ? "Preview not ready"
              : result?.error?.code === "APPROVAL_UNCERTAIN" ? "Approval uncertain"
                : "Preview ready for approval";
      return {
        kind: "preview",
        restaurant: turn.preview.restaurant.name,
        totalRupees: turn.preview.totalRupees,
        etaMinutes: turn.preview.etaMinutes,
        status,
        approvalsNeeded: turn.preview.confirmationsNeeded
      };
    }
    if (turn.order) {
      return {
        kind: "tracking",
        restaurant: turn.order.restaurant.name,
        totalRupees: turn.order.totalRupees,
        etaMinutes: turn.order.etaMinutes,
        status: statusLabel(turn.order.status),
        approvalsNeeded: null
      };
    }
  }
  return null;
}
