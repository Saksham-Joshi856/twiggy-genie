import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteCart, type Dish } from "../src/commerce/quote.ts";
import type { Profile } from "../src/commerce/food.ts";

const user: Profile = { diet: "veg", allergens: ["peanut"], budgetPaise: 50000 };
const shop = { id: "r1", open: true, distanceKm: 3.1 };
const dish: Dish = {
  restaurantId: shop.id, pricePaise: 24000, prepMinutes: 20,
  kind: "veg", jainFriendly: false, allergens: ["milk"]
};
const line = { dish, quantity: 1 };

test("travel rounds up and an exact 30 minute ETA qualifies", () => {
  assert.deepEqual(quoteCart(user, shop, [line], { maxMinutes: 30 }), {
    totalPaise: 24000, etaMinutes: 30, confirmationsNeeded: 1
  });
  assert.equal(quoteCart(user, shop, [line], { maxMinutes: 29 }).error, "TOO_SLOW");
});

test("one delivery with the slowest dish sets the ETA", () => {
  const side = { dish: { ...dish, pricePaise: 5000, prepMinutes: 4 }, quantity: 2 };
  assert.deepEqual(quoteCart(user, shop, [line, side]), {
    totalPaise: 34000, etaMinutes: 30, confirmationsNeeded: 1
  });
});

test("make it two exceeds the request even when the profile allows it", () => {
  const two = [{ dish, quantity: 2 }];
  assert.deepEqual(quoteCart(user, shop, two, { maxPaise: 29999 }), {
    error: "OVER_BUDGET", totalPaise: 48000
  });
});

test("a looser request cannot silently raise the profile limit", () => {
  const result = quoteCart(user, shop, [{ dish, quantity: 3 }], { maxPaise: 90000 });
  assert.equal(result.error, "OVER_BUDGET");
});

test("the second item can invalidate the whole cart", () => {
  const unsafe = { dish: { ...dish, allergens: ["peanuts"] }, quantity: 1 };
  assert.equal(quoteCart(user, shop, [line, unsafe]).error, "ALLERGEN");
});

test("closed restaurants and mixed carts are rejected", () => {
  assert.equal(quoteCart(user, { ...shop, open: false }, [line]).error, "CLOSED");
  const other = { ...dish, restaurantId: "r2" };
  assert.equal(quoteCart(user, shop, [line, { dish: other, quantity: 1 }]).error, "MIXED_RESTAURANTS");
});

test("empty cart and invalid quantities never produce a quote", () => {
  assert.equal(quoteCart(user, shop, []).error, "EMPTY_CART");
  for (const quantity of [0, -1, 0.5, NaN, Infinity]) {
    assert.equal(quoteCart(user, shop, [{ dish, quantity }]).error, "INVALID_LINE");
  }
});

test("invalid budget, negative prices and unsafe totals are rejected", () => {
  assert.equal(quoteCart(user, shop, [line], { maxPaise: NaN }).error, "INVALID_INPUT");
  const negative = { ...line, dish: { ...dish, pricePaise: -1 } };
  assert.equal(quoteCart(user, shop, [negative]).error, "INVALID_LINE");
  const huge = { dish, quantity: Number.MAX_SAFE_INTEGER };
  assert.equal(quoteCart(user, shop, [huge]).error, "INVALID_TOTAL");
});

test("only totals strictly above ₹2,000 require two confirmations", () => {
  const profile = { ...user, budgetPaise: 300000 };
  function quote(pricePaise: number) {
    return quoteCart(profile, shop, [{ dish: { ...dish, pricePaise }, quantity: 1 }]);
  }
  assert.equal(quote(200000).confirmationsNeeded, 1);
  assert.equal(quote(200001).confirmationsNeeded, 2);
});

test("a zero-priced dish cannot produce a quote", () => {
  const free = { ...line, dish: { ...dish, pricePaise: 0 } };
  assert.equal(quoteCart(user, shop, [free]).error, "INVALID_LINE");
});

test("unsupported profile allergens block the cart", () => {
  assert.equal(quoteCart({ ...user, allergens: ["nuts"] }, shop, [line]).error, "UNSUPPORTED_ALLERGEN");
});

test("under ₹300 excludes exactly ₹300 while up to ₹300 includes it", () => {
  const lunch = { ...line, dish: { ...dish, pricePaise: 30_000 } };
  assert.equal(quoteCart(user, shop, [lunch], { maxPaise: 29_999 }).error, "OVER_BUDGET");
  assert.deepEqual(quoteCart(user, shop, [lunch], { maxPaise: 30_000 }), {
    totalPaise: 30_000, etaMinutes: 30, confirmationsNeeded: 1
  });
});

test("the saved delivery window covers the slowest item plus travel even without a request limit", () => {
  const saved = { ...user, maxDeliveryMinutes: 30 };
  const slower = { dish: { ...dish, prepMinutes: 21 }, quantity: 1 };
  assert.equal(quoteCart(saved, shop, [line]).etaMinutes, 30);
  assert.equal(quoteCart(saved, shop, [line], { maxMinutes: 29 }).error, "TOO_SLOW");
  for (const limits of [{}, { maxMinutes: 90 }]) {
    assert.deepEqual(quoteCart(saved, shop, [line, slower], limits), { error: "TOO_SLOW", etaMinutes: 31 });
  }
});
