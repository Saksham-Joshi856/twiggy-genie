import assert from "node:assert/strict";
import test from "node:test";
import type { ApprovalResult } from "../src/commerce/approvals.ts";
import type { Preferences } from "../src/commerce/preferences.ts";
import type { SafePreview } from "../src/chat/orchestration.ts";
import { beginTurn, initialGenieState, setApprovalResult, type GenieState } from "../src/genie/conversation.ts";
import {
  conversationConstraintChips,
  currentOrderSummary,
  latestTurnConstraints,
  toolStepLabel
} from "../src/genie/view.ts";

const CONV = "33333333-3333-4333-8333-333333333333";
const ORDER = "11111111-1111-4111-8111-111111111111";
const REF = "apr_" + "a".repeat(43);

const preview: SafePreview = {
  readyForApproval: true,
  problem: null,
  cartVersion: 2,
  restaurant: { restaurantId: "R001", name: "Sweet Corner 85" },
  items: [{ dishId: "D0001", name: "Masala Dosa", quantity: 1, unitRupees: "272.00", lineRupees: "272.00" }],
  totalRupees: "272.00",
  etaMinutes: 20,
  confirmationsNeeded: 1,
  expiresAt: "2026-12-27T12:10:00.000Z",
  approvalReference: REF,
  approvalStage: "awaiting_approval"
};

function approvalResult(overrides: Partial<ApprovalResult> = {}): ApprovalResult {
  return {
    state: "awaiting_approval",
    approval: {
      approvalReference: REF, kind: "order",
      restaurant: { restaurantId: "R001", name: "Sweet Corner 85" },
      items: preview.items, totalRupees: "272.00", etaMinutes: 20, cartVersion: 2,
      expiresAt: preview.expiresAt, requiredApprovals: 1, currentStage: "awaiting_approval"
    },
    order: null,
    trackedOrder: null,
    replayed: false,
    error: null,
    ...overrides
  };
}

test("genie view: tool step labels reflect real pending, completed and failed states", () => {
  assert.equal(toolStepLabel("search_restaurants", "pending"), "Searching restaurants");
  assert.equal(toolStepLabel("search_restaurants", "completed"), "Searched restaurants");
  assert.equal(toolStepLabel("search_restaurants", "failed"), "Restaurant search failed");
  assert.equal(toolStepLabel("view_cart", "pending"), "Checking the shared cart");
  assert.equal(toolStepLabel("add_to_cart", "completed"), "Updated the cart");
  assert.equal(toolStepLabel("preview_order", "pending"), "Preparing an order preview");
  assert.equal(toolStepLabel("track_order", "completed"), "Checked order status");
  assert.equal(toolStepLabel("unknown_tool", "pending"), "unknown tool…");
  assert.equal(toolStepLabel("unknown_tool", "completed"), "unknown tool");
});

test("genie view: conversation constraints come from the latest server constraints and keep their source", () => {
  assert.equal(latestTurnConstraints(initialGenieState()), null);
  const saved: Partial<Preferences> = {
    city: "Bengaluru", deliveryAddress: "12 MG Road", diet: "veg",
    allergens: ["peanut"], budgetPaise: 30000, maxDeliveryMinutes: 30
  };
  let state: GenieState = { ...initialGenieState(), conversationId: CONV };
  state = beginTurn(state, "Find lunch", "turn-1");
  state.turns[0].constraints = { diet: "nonveg", maxDeliveryMinutes: 60 };
  state = beginTurn(state, "Make it quicker", "turn-2");
  state.turns[1].constraints = {
    diet: "veg", excludedAllergens: ["peanut"], budgetPaise: 30000, budgetMode: "upTo",
    maxDeliveryMinutes: 20, cuisine: "South Indian"
  };
  state = beginTurn(state, "No constraints change", "turn-3");

  // The latest turn with server constraints wins; a later turn without them keeps it active.
  const active = latestTurnConstraints(state);
  assert.equal(active?.maxDeliveryMinutes, 20);
  assert.equal(active?.diet, "veg");

  const chips = conversationConstraintChips(state, saved);
  const byKey = Object.fromEntries(chips.map(chip => [chip.key, chip]));
  assert.equal(byKey.diet.source, "Saved profile");
  assert.equal(byKey.cuisine.source, "This chat");
  assert.equal(byKey.eta.source, "This chat");
  assert.equal(byKey.allergens.source, "Saved profile");
  assert.equal(byKey.budget.source, "Saved profile");
  assert.deepEqual(conversationConstraintChips({ ...state, turns: [] }, saved), []);
});

test("genie view: current order summary is read-only and follows the latest preview, receipt and order", () => {
  assert.equal(currentOrderSummary(initialGenieState()), null);

  let state: GenieState = { ...initialGenieState(), conversationId: CONV };
  state = beginTurn(state, "Preview my order", "turn-1");
  state.turns[0].preview = preview;
  let summary = currentOrderSummary(state);
  assert.ok(summary);
  assert.equal(summary?.kind, "preview");
  assert.equal(summary?.restaurant, "Sweet Corner 85");
  assert.equal(summary?.totalRupees, "272.00");
  assert.equal(summary?.status, "Preview ready for approval");
  assert.equal(summary?.approvalsNeeded, 1);
  assert.deepEqual(Object.keys(summary!).sort(), ["approvalsNeeded", "etaMinutes", "kind", "restaurant", "status", "totalRupees"]);

  // The second-approval stage is stated without adding an approval control.
  state = setApprovalResult(state, "turn-1", approvalResult({ state: "awaiting_second_approval" }));
  assert.equal(currentOrderSummary(state)?.status, "Waiting for second approval");

  // A server-confirmed receipt switches the summary to placed with the real total.
  state = setApprovalResult(state, "turn-1", approvalResult({
    state: "placed",
    order: { orderId: ORDER, status: "PLACED", totalRupees: "2400.04", etaMinutes: 20, placedAt: "2026-12-27T12:00:00.000Z", replayed: false }
  }));
  summary = currentOrderSummary(state);
  assert.equal(summary?.kind, "placed");
  assert.equal(summary?.totalRupees, "2400.04");
  assert.equal(summary?.status, "Order placed");

  // A tracked order card becomes the current summary; it carries no approval fields.
  let tracking: GenieState = { ...initialGenieState(), conversationId: CONV };
  tracking = beginTurn(tracking, "Track my order", "turn-1");
  tracking.turns[0].order = {
    orderId: ORDER, status: "PREPARING", estimatedDeliveryAt: null,
    timeline: [], restaurant: { restaurantId: "R001", name: "Sweet Corner 85" },
    items: preview.items, totalRupees: "272.00", etaMinutes: 20,
    placedAt: "2026-12-27T12:00:00.000Z", canCancel: false
  };
  summary = currentOrderSummary(tracking);
  assert.equal(summary?.kind, "tracking");
  assert.equal(summary?.status, "Preparing");
  assert.equal(summary?.approvalsNeeded, null);
});
