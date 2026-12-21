import { test } from "node:test";
import assert from "node:assert/strict";
import type { Catalogue } from "../src/commerce/catalogue.ts";
import type { Profile } from "../src/commerce/food.ts";
import { findDishes } from "../src/commerce/search.ts";

// Even with no candidate restaurants, bad input must produce a field-specific error.
const empty: Catalogue = { restaurants: new Map(), dishes: new Map() };
const user: Profile = { diet: "veg", allergens: [], budgetPaise: 50_000 };
const query = { city: "Unknown city", destination: { lat: 0, lng: 0 } };

test("zero, negative, fractional and unsafe search quantities are invalid", () => {
  for (const quantity of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => findDishes(empty, user, { ...query, quantity }), { name: "RangeError", message: /quantity/ });
  }
});

test("every numeric search filter rejects NaN and infinities", () => {
  for (const field of ["quantity", "minSpice", "minRating", "maxPaise", "maxMinutes"]) {
    for (const value of [NaN, Infinity, -Infinity]) {
      assert.throws(() => findDishes(empty, user, { ...query, [field]: value }),
        { name: "RangeError", message: new RegExp(field) });
    }
  }
});

test("spice levels are integers from 0 to 5 and restaurant ratings can be decimal", () => {
  for (const minSpice of [-1, 2.5, 6]) {
    assert.throws(() => findDishes(empty, user, { ...query, minSpice }), /minSpice/);
  }
  for (const minRating of [-0.1, 5.1]) {
    assert.throws(() => findDishes(empty, user, { ...query, minRating }), /minRating/);
  }
});

test("budget and time limits must be non-negative safe integers", () => {
  for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => findDishes(empty, user, { ...query, maxPaise: value }), /maxPaise/);
    assert.throws(() => findDishes(empty, user, { ...query, maxMinutes: value }), /maxMinutes/);
    assert.throws(() => findDishes(empty, { ...user, budgetPaise: value }, query), /budgetPaise/);
  }
});

test("invalid coordinates are rejected even for an unknown city", () => {
  for (const lat of [-91, 91, NaN, Infinity]) {
    assert.throws(() => findDishes(empty, user, { ...query, destination: { lat, lng: 0 } }), /lat/);
  }
  for (const lng of [-181, 181, NaN, -Infinity]) {
    assert.throws(() => findDishes(empty, user, { ...query, destination: { lat: 0, lng } }), /lng/);
  }
  // @ts-expect-error Simulate a caller omitting the required destination at runtime.
  assert.throws(() => findDishes(empty, user, { city: query.city }), /destination/);
});

test("a city is required and cannot be blank", () => {
  for (const city of ["", "  "]) {
    assert.throws(() => findDishes(empty, user, { ...query, city }), /city/);
  }
  // @ts-expect-error Simulate a caller omitting the required city at runtime.
  assert.throws(() => findDishes(empty, user, { destination: query.destination }), /city/);
});

test("optional text and vegetarian filters reject the wrong runtime types", () => {
  for (const [field, value] of Object.entries({ cuisine: 1, dishName: false, vegOnly: "false" })) {
    assert.throws(() => findDishes(empty, user, { ...query, [field]: value }),
      { name: "RangeError", message: new RegExp(field) });
  }
});

test("search reports missing and unsupported profile allergens separately", () => {
  assert.throws(() => findDishes(empty, { ...user, allergens: [" "] }, query), /MISSING_ALLERGEN_DATA/);
  assert.throws(() => findDishes(empty, { ...user, allergens: ["nuts"] }, query), /UNSUPPORTED_ALLERGEN/);
});

test("valid boundary filters with no matching dishes return an empty list", () => {
  for (const minSpice of [0, 5]) {
    assert.deepEqual(findDishes(empty, user, {
      ...query, destination: { lat: -90, lng: 180 }, quantity: 1, minSpice,
      minRating: 4.5, maxPaise: 0, maxMinutes: 0
    }), []);
  }
});
