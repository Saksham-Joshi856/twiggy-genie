import test from "node:test";
import assert from "node:assert/strict";
import { emptyCart, type Draft } from "../src/commerce/cart.ts";
import { destinations, type Preferences } from "../src/commerce/preferences.ts";
import { approvalStep, checkoutTerms, previewLifetimeMs, recheck } from "../src/commerce/checkout.ts";

const profile: Preferences = {
  diet: "veg", allergens: ["peanut"], deliveryAddress: "Campus", city: "Pune",
  budgetPaise: 300000, maxDeliveryMinutes: 20
};
function cart(price = 200000): Draft {
  const restaurant = { id: "R001", name: "Lunch", city: "Pune", open: true, ...destinations.Pune };
  return { ...emptyCart(8), items: [{ quantity: 1, dish: {
    id: "D0001", name: "Meal", kind: "veg", jainFriendly: false, allergens: ["dairy"],
    pricePaise: price, prepMinutes: 20, restaurant, restaurantId: restaurant.id
  } }] };
}

function saved(price = 200000) {
  const terms = checkoutTerms(profile, cart(price));
  assert.equal(terms.state, "ready");
  return {
    snapshot: terms.snapshot, cartVersion: 8, confirmationsNeeded: terms.summary.confirmationsNeeded,
    confirmationsCompleted: 0, idempotencyKeyHash: null, secondApprovalId: null,
    expiresAt: new Date(previewLifetimeMs), consumedAt: null
  };
}

test("checkout freezes the selected lines, delivery details, total and ETA", () => {
  const draft = cart();
  const result = checkoutTerms(profile, draft);
  assert.equal(result.state, "ready");
  draft.items[0].quantity++;
  draft.items[0].dish.pricePaise = 1;
  assert.equal(result.snapshot.totalPaise, 200000);
  assert.equal(result.snapshot.etaMinutes, 20);
  assert.equal(result.snapshot.deliveryAddress, "Campus");
  assert.equal(result.snapshot.items[0].quantity, 1);
  assert.equal(result.snapshot.items[0].unitPaise, 200000);
  assert.equal(checkoutTerms(profile, emptyCart()).state, "rejected");
});

test("exactly ₹2,000 takes one approval, one paisa more needs a distinct second action", () => {
  const now = new Date(10);
  assert.equal(approvalStep(saved(), "key", undefined, now).state, "submit");
  const large = saved(200001);
  assert.equal(approvalStep(large, "key", undefined, now).state, "ask");
  assert.equal(approvalStep(large, "key", "guessed", now).state, "rejected");
  const first = { ...large, confirmationsCompleted: 1, idempotencyKeyHash: "key", secondApprovalId: "second" };
  assert.equal(approvalStep(first, "key", undefined, now).state, "ask");
  assert.equal(approvalStep(first, "key", "wrong", now).state, "rejected");
  assert.equal(approvalStep(first, "different", "second", now).state, "rejected");
  assert.equal(approvalStep(first, "key", "second", now).state, "submit");
});

test("expiration is exclusive at ten minutes, including between approvals", () => {
  const single = saved();
  assert.equal(approvalStep(single, "k", undefined, new Date(599999)).state, "submit");
  const late = approvalStep(single, "k", undefined, new Date(600000));
  assert.equal(late.state, "rejected");
  assert.equal(late.error.code, "PREVIEW_EXPIRED");
  const first = { ...saved(200001), confirmationsCompleted: 1, secondApprovalId: "s", idempotencyKeyHash: "k" };
  assert.equal(approvalStep(first, "k", "s", new Date(600001)).state, "rejected");
});

test("a consumed approval can only replay its own receipt", () => {
  const used = { ...saved(), idempotencyKeyHash: "k", consumedAt: new Date(5), confirmationsCompleted: 1 };
  assert.equal(approvalStep(used, "k", undefined, new Date(600001)).state, "replay");
  assert.equal(approvalStep(used, "other", undefined, new Date(6)).state, "rejected");
  assert.equal(approvalStep(used, "k", "extra", new Date(6)).state, "rejected");
  assert.equal(approvalStep({ ...saved(), snapshot: null }, "k", undefined, new Date(5)).state, "rejected");
});

test("a valid draft must still match the exact preview after edits or a menu update", () => {
  const old = saved();
  assert.equal(recheck(old, profile, cart()).state, "ready");
  for (const change of [
    (d: Draft) => d.version++,
    (d: Draft) => d.items[0].dish.name = "Replacement",
    (d: Draft) => d.items[0].dish.pricePaise--,
    (d: Draft) => d.items[0].dish.prepMinutes--,
    (d: Draft) => d.items[0].dish.restaurant.open = false,
    (d: Draft) => d.items[0].dish.kind = "meat",
    (d: Draft) => d.items[0].dish.allergens = ["peanut"]
  ]) {
    const draft = cart();
    change(draft);
    assert.equal(recheck(old, profile, draft).state, "rejected");
  }
});

test("new delivery details and profile restrictions require another review", () => {
  const old = saved();
  const edits: Partial<Preferences>[] = [
    { deliveryAddress: "Next street" }, { city: "Mumbai" }, { diet: "jain" },
    { allergens: ["dairy"] }, { maxDeliveryMinutes: 19 }, { budgetPaise: 199999 },
    { allergens: ["soy"] }, { budgetPaise: 310000 }
  ];
  for (const edit of edits) assert.equal(recheck(old, { ...profile, ...edit }, cart()).state, "rejected");
});
