import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import type { Catalogue, MenuItem, Restaurant } from "../src/commerce/catalogue.ts";
import { isOfficialAllergen } from "../src/commerce/food.ts";

const postgresIntMax = 2_147_483_647;

// The loader validates individual records. Also reject partial v1 exports and
// values that fit JavaScript's safe integer range but overflow PostgreSQL Int.
export function checkImport(catalogue: Catalogue) {
  const { restaurants, dishes } = catalogue;
  assert.equal(restaurants.size, 120, "Incomplete restaurant list");
  assert.equal(dishes.size, 3000, "Incomplete dish list");

  const counts = new Map<string, number>();
  for (const dish of dishes.values()) {
    assert(dish.pricePaise <= postgresIntMax, "Price exceeds PostgreSQL Int");
    assert(dish.prepMinutes <= postgresIntMax, "Prep time exceeds PostgreSQL Int");
    counts.set(dish.restaurantId, (counts.get(dish.restaurantId) ?? 0) + 1);
  }
  for (const id of restaurants.keys()) {
    assert.equal(counts.get(id), 25, "Expected 25 dishes per restaurant");
  }
}

function compareRows<T extends { id: string }>(source: Map<string, T>, stored: T[]) {
  assert.equal(stored.length, source.size, "Row count mismatch");
  const seen = new Set<string>();
  for (const row of stored) {
    assert(!seen.has(row.id), "Duplicate ID");
    seen.add(row.id);
    assert(isDeepStrictEqual(source.get(row.id), row), "Stored row differs from source");
  }
}

export function verifyCatalogue(source: Catalogue, restaurants: Restaurant[], dishes: MenuItem[]) {
  checkImport(source);
  compareRows(source.restaurants, restaurants);
  compareRows(source.dishes, dishes);

  // Full row equality also proves that each menu has the same 25 dishes.
  const ids = new Set(restaurants.map(r => r.id));
  const stats = {
    restaurants: restaurants.length,
    dishes: dishes.length,
    cities: new Set(restaurants.map(r => r.city)).size,
    open: restaurants.filter(r => r.open).length,
    closed: restaurants.filter(r => !r.open).length,
    zeroSpice: dishes.filter(d => d.spiceLevel === 0).length,
    jainFriendly: dishes.filter(d => d.jainFriendly).length,
    veg: dishes.filter(d => d.kind === "veg").length,
    egg: dishes.filter(d => d.kind === "egg").length,
    meat: dishes.filter(d => d.kind === "meat").length,
    orphans: dishes.filter(d => !ids.has(d.restaurantId)).length,
    invalidPrices: dishes.filter(d => !Number.isInteger(d.pricePaise) || d.pricePaise <= 0).length,
    invalidAllergens: dishes.filter(d => !d.allergens?.every(isOfficialAllergen)).length,
  };
  assert.deepEqual(stats, {
    restaurants: 120, dishes: 3000, cities: 6, open: 111, closed: 9,
    zeroSpice: 430, jainFriendly: 768, veg: 2032, egg: 193, meat: 775,
    orphans: 0, invalidPrices: 0, invalidAllergens: 0,
  });
  return stats;
}
