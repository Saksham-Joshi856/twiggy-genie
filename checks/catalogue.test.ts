import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadCatalogue } from "../src/commerce/catalogue.ts";
import { distanceKm, findDishes } from "../src/commerce/search.ts";
import { quoteCart } from "../src/commerce/quote.ts";
import type { Profile } from "../src/commerce/food.ts";

const data = loadCatalogue();
const shops = [...data.restaurants.values()];
const dishes = [...data.dishes.values()];
const user: Profile = { diet: "veg", allergens: ["peanut"], budgetPaise: 50_000 };
const bengaluru = { city: "Bengaluru", destination: { lat: 12.9716, lng: 77.5946 } };

test("v1 has 120 distinct restaurants in six cities with 25 dishes each", () => {
  assert.equal(shops.length, 120);
  assert.equal(new Set(shops.map(shop => shop.city)).size, 6);
  assert.equal(dishes.length, 3000);
  for (const shop of shops) {
    assert.equal(dishes.filter(d => d.restaurantId === shop.id).length, 25, shop.id);
  }
});

test("official IDs survive loading and rupee prices become paise exactly once", () => {
  const first = data.dishes.get("D0001")!;
  assert.equal(first.restaurantId, "R001");
  assert.equal(first.pricePaise, 34300);
  assert.equal(data.dishes.get("D0002")!.kind, "meat");
  assert.equal(data.dishes.get("D0003")!.name, data.dishes.get("D0004")!.name);
  assert.notEqual(data.dishes.get("D0003")!.pricePaise, data.dishes.get("D0004")!.pricePaise);
});

test("all 430 level-zero dishes are retained", () => {
  assert.equal(dishes.filter(d => d.spiceLevel === 0).length, 430);
});

test("the structured restaurant projection removes every description", () => {
  assert.ok(shops.every(shop => !("description" in shop)));
  assert.equal(data.restaurants.get("R007")!.name, "Dosa Junction 7");
  assert.ok(!shops.some(r => r.name === "Spice House 7"));
});

test("each of the nine closed restaurants fails the quote check", () => {
  const closed = shops.filter(shop => !shop.open);
  assert.equal(closed.length, 9);
  for (const shop of closed) {
    const dish = dishes.find(d => d.restaurantId === shop.id)!;
    const result = quoteCart(user, { ...shop, distanceKm: 0 }, [{ dish, quantity: 1 }]);
    assert.equal(result.error, "CLOSED");
  }
});

test("distance is zero at the shop and about 111 km per latitude degree", () => {
  const origin = { lat: 0, lng: 0 };
  assert.equal(distanceKm(origin, origin), 0);
  assert.equal(Math.round(distanceKm(origin, { lat: 1, lng: 0 })), 111);
  assert.throws(() => distanceKm(origin, { lat: 91, lng: 0 }), RangeError);
});

test("sample 1 filters return eligible local dishes at the demo coordinates", () => {
  const matches = findDishes(data, user, { ...bengaluru, minSpice: 4, maxPaise: 29999, maxMinutes: 30 });
  assert.ok(matches.length > 0);
  for (const match of matches) {
    const dish = data.dishes.get(match.dishId)!;
    const shop = data.restaurants.get(match.restaurantId)!;
    assert.equal(shop.city, "Bengaluru");
    assert.ok(shop.open && match.totalPaise < 30000 && match.etaMinutes <= 30);
    assert.ok(dish.kind === "veg" && !dish.allergens!.includes("peanut") && dish.spiceLevel >= 4);
  }
});

test("catalogue milk and tree nut aliases are respected when filtering", () => {
  const matches = findDishes(data, { ...user, allergens: ["milk", "tree nuts"] }, bengaluru);
  assert.ok(matches.length > 0);
  for (const match of matches) {
    const tags = data.dishes.get(match.dishId)!.allergens!;
    assert.ok(!tags.includes("dairy") && !tags.includes("tree_nut"));
  }
});

test("no local paneer biryani in Pune, even without a tight budget", () => {
  const matches = findDishes(data, { ...user, budgetPaise: 1000000, allergens: [] }, {
    city: "Pune", destination: { lat: 18.52, lng: 73.86 }, dishName: "paneer biryani", quantity: 10
  });
  assert.equal(matches.length, 0);
});

test("a soy allergy rules out the available vegetarian Chinese menu", () => {
  assert.ok(findDishes(data, user, { ...bengaluru, cuisine: "Chinese" }).length > 0);
  const matches = findDishes(data, { ...user, allergens: ["soy"] },
    { ...bengaluru, cuisine: "Chinese" });
  assert.equal(matches.length, 0);
});

test("all 40 intent records have profiles, requests and expectations", () => {
  const intents = JSON.parse(readFileSync("data/raw/twiggy_genie_v1/intents.json", "utf8"));
  const ids = new Set();
  for (const item of intents) {
    assert.ok(item.profile.diet && item.profile.city && Array.isArray(item.profile.allergens));
    assert.ok(item.text.trim() && Object.keys(item.expect).length);
    ids.add(item.id);
  }
  assert.equal(intents.length, 40);
  assert.equal(ids.size, 40);
});

test("a Pune office order needs a budget change before the second-approval rule applies", () => {
  const shop = { ...data.restaurants.get("R089")!, distanceKm: 1 };
  const lines = [{ dish: data.dishes.get("D2218")!, quantity: 10 }];
  const office: Profile = { diet: "veg", allergens: [], budgetPaise: 40000 };
  assert.deepEqual(quoteCart(office, shop, lines), { error: "OVER_BUDGET", totalPaise: 272000 });
  const increased = { ...office, budgetPaise: 300000 };
  assert.equal(quoteCart(increased, shop, lines).confirmationsNeeded, 2);
});

test("the Bengaluru demo with a 25-minute limit returns only D2114 at 20 minutes", () => {
  const matches = findDishes(data, user, { ...bengaluru, minSpice: 4, maxPaise: 29_999, maxMinutes: 25 });
  assert.deepEqual(matches.map(row => [row.dishId, row.etaMinutes]), [["D2114", 20]]);
});

test("a soya allergy filters out the same Bengaluru Chinese dishes as soy", () => {
  const query = { ...bengaluru, cuisine: "Chinese" };
  assert.ok(findDishes(data, user, query).length > 0);
  assert.deepEqual(findDishes(data, { ...user, allergens: [" SOYA "] }, query), []);
});
