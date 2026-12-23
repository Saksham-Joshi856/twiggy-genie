import assert from "node:assert/strict";
import test from "node:test";
import { cartView, emptyCart, planCart, parseCartLimits, type CartDish, type Draft } from "../src/commerce/cart.ts";
import { destinations, type Preferences } from "../src/commerce/preferences.ts";

const profile: Preferences = {
  city: "Pune", deliveryAddress: "Pune demo", diet: "veg", allergens: ["peanut"],
  budgetPaise: 50000, maxDeliveryMinutes: 30
};
const shop = { id: "R001", name: "Lunch", city: "Pune", open: true, ...destinations.Pune };
const rice: CartDish = {
  id: "D0002", name: "Rice", kind: "veg", restaurant: shop, restaurantId: shop.id,
  jainFriendly: true, allergens: [], pricePaise: 12000, prepMinutes: 12
};

function add(current: Draft, dish = rice, data = {}, quantity = 1) {
  const limits = parseCartLimits(data);
  assert.ok(limits);
  return planCart(profile, current, { type: "add", dishId: dish.id, quantity, limits }, dish);
}

test("repeat add increments one line, set replaces and the slowest dish determines ETA", () => {
  const one = add(emptyCart()).next!;
  const two = add(one);
  assert.equal(two.cart.items.length, 1);
  assert.equal(two.cart.items[0].quantity, 2);
  const second = add(two.next!, { ...rice, id: "D0003", prepMinutes: 30 });
  assert.equal(second.cart.totalPaise, 36000);
  assert.equal(second.cart.remainingPaise, 14000);
  assert.equal(second.cart.etaMinutes, 30);
  const edit = planCart(profile, second.next!, { type: "set", dishId: rice.id, quantity: 1 });
  assert.equal(edit.cart.totalPaise, 24000);
  assert.equal(edit.cart.version, 4);
  const removed = planCart(profile, edit.next!, { type: "remove", dishId: "D0003" });
  assert.equal(removed.cart.etaMinutes, 12);
  assert.deepEqual(planCart(profile, removed.next!, { type: "clear" }).next, emptyCart(6));
});

test("unsafe second dish returns the old snapshot and never schedules a write", () => {
  const current = add(emptyCart()).next!;
  const original = structuredClone(current);
  const cases: [Partial<CartDish>, string][] = [
    [{ kind: "meat" }, "DIET"], [{ kind: "egg" }, "DIET"],
    [{ allergens: ["peanut"] }, "ALLERGEN"], [{ allergens: null }, "MISSING_ALLERGEN_DATA"],
    [{ restaurantId: "R002", restaurant: { ...shop, id: "R002" } }, "MIXED_RESTAURANTS"],
    [{ pricePaise: 38001 }, "OVER_BUDGET"], [{ prepMinutes: 31 }, "TOO_SLOW"],
    [{ pricePaise: 0 }, "INVALID_LINE"]
  ];
  for (const [changes, code] of cases) {
    const result = add(current, { ...rice, id: "D0001", ...changes }, { diet: "nonveg", budgetRupees: 1000 });
    assert.equal(result.error?.code, code);
    assert.equal(result.error?.dishId, "D0001");
    assert.ok(result.error?.reason);
    assert.equal(result.next, undefined);
    assert.deepEqual(result.cart, cartView(profile, original));
    assert.deepEqual(current, original);
  }
});

test("closed and out-of-city restaurants cannot start a cart", () => {
  assert.equal(add(emptyCart(), { ...rice, restaurant: { ...shop, open: false } }).error?.code, "CLOSED");
  assert.equal(add(emptyCart(), { ...rice, restaurant: { ...shop, city: "Delhi" } }).error?.code, "CITY_MISMATCH");
});

test("₹299.99 fails under ₹299.99 and fits up to ₹299.99", () => {
  const dish = { ...rice, pricePaise: 29999 };
  const budgetRupees = "299.99";
  assert.equal(add(emptyCart(), dish, { budgetRupees, budgetMode: "under" }).error?.code, "OVER_BUDGET");
  assert.equal(add(emptyCart(), dish, { budgetRupees, budgetMode: "upTo" }).cart.remainingPaise, 0);
});

test("a tighter request survives later edits and resets on removing the final line", () => {
  const draft = add(emptyCart(), rice, {
    diet: "jain", allergens: ["milk"], maxMinutes: 15, budgetRupees: "240"
  }).next!;
  const item = { ...rice, id: "D0004" };
  assert.equal(add(draft, { ...item, jainFriendly: false }).error?.code, "DIET");
  assert.equal(add(draft, { ...item, allergens: ["dairy"] }).error?.code, "ALLERGEN");
  assert.equal(add(draft, { ...item, pricePaise: 5000, prepMinutes: 16 }).error?.code, "TOO_SLOW");
  assert.equal(add(draft, rice, { budgetRupees: 800 }).error?.code, "OVER_BUDGET");
  assert.equal(planCart(profile, draft, { type: "set", dishId: rice.id, quantity: 2 }).error?.code, "OVER_BUDGET");
  assert.deepEqual(planCart(profile, draft, { type: "remove", dishId: rice.id }).next, emptyCart(2));
});

test("recheck existing lines on a changed profile or stricter add", () => {
  const draft = add(emptyCart(), { ...rice, allergens: ["soy"] }).next!;
  const updated: Preferences = { ...profile, allergens: ["soy"] };
  assert.equal(planCart(updated, draft, { type: "read" }).cart.problem?.code, "ALLERGEN");
  assert.equal(planCart(updated, draft, { type: "clear" }).cart.itemCount, 0);
  const rejection = add(draft, { ...rice, id: "D0003" }, { allergens: ["soya"] });
  assert.equal(rejection.error?.dishId, rice.id);
  assert.equal(rejection.next, undefined);
});

test("reject invalid quantities, missing items, stale versions and malformed constraints", () => {
  const draft = add(emptyCart()).next!;
  for (const quantity of [0, -1, 1.5, NaN, Infinity, 2147483648]) {
    assert.equal(add(draft, rice, {}, quantity).error?.code, "INVALID_QUANTITY");
  }
  for (const limits of [{ budgetMode: "upTo" }, { budgetRupees: "10.001" }, { diet: "any" },
    { allergens: ["nuts"] }, { maxMinutes: -1 }, { allergens: null }]) assert.equal(parseCartLimits(limits), null);
  assert.equal(planCart(profile, draft, { type: "remove", dishId: "D0009" }).error?.code, "NOT_IN_CART");
  assert.equal(planCart(profile, draft, { type: "clear" }, undefined, 0).error?.code, "STALE_CART");
});
