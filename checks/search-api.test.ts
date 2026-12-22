import { test } from "node:test";
import assert from "node:assert/strict";
import { handleSearch } from "../src/app/api/search/handler.ts";
import { loadCatalogue } from "../src/commerce/catalogue.ts";

const catalogue = loadCatalogue();
const POST = (request: Request) => handleSearch(request, async () => catalogue);

const lunch = {
  city: "Bengaluru", diet: "veg", allergens: ["peanut"],
  budgetRupees: 300, budgetMode: "under", maxMinutes: 30, minSpice: 4
};

async function search(changes = {}) {
  const response = await POST(new Request("http://localhost/api/search", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...lunch, ...changes })
  }));
  return { status: response.status, body: await response.json() };
}

test("POST search returns four Bengaluru dishes without raw restaurant records", async () => {
  const { status, body } = await search();
  assert.equal(status, 200);
  assert.equal(body.results.length, 4);
  assert.equal(body.results[0].totalPaise, 27_200);
  assert.ok(!JSON.stringify(body).includes("description"));
});

test("a 25-minute request returns D2114 alone with a 20-minute ETA", async () => {
  const { status, body } = await search({ maxMinutes: 25 });
  assert.equal(status, 200);
  assert.equal(body.results.length, 1);
  assert.equal(body.results[0].dishId, "D2114");
  assert.equal(body.results[0].etaMinutes, 20);
});

test("invalid quantities and out-of-range filters produce HTTP 400", async () => {
  for (const input of [{ quantity: 0 }, { quantity: 0.5 }, { minSpice: 6 }, { maxMinutes: -1 }]) {
    const { status, body } = await search(input);
    assert.equal(status, 400);
    assert.equal(body.error.code, "INVALID_INPUT");
  }
});

test("unsupported allergens produce an explicit HTTP 400 error", async () => {
  const { status, body } = await search({ allergens: ["nuts"] });
  assert.equal(status, 400);
  assert.equal(body.error.code, "UNSUPPORTED_ALLERGEN");
});

test("a valid search without matches is HTTP 200 with an empty array", async () => {
  const { status, body } = await search({ maxMinutes: 1 });
  assert.equal(status, 200);
  assert.deepEqual(body.results, []);
});

test("the request budget distinguishes exactly ₹272 from one paisa more", async () => {
  const exact = await search({ budgetRupees: 272 });
  assert.equal(exact.status, 200);
  assert.deepEqual(exact.body.results, []);
  const above = await search({ budgetRupees: "272.01" });
  const inclusive = await search({ budgetRupees: "272.00", budgetMode: "upTo" });
  assert.equal(above.body.results.length, 3);
  assert.deepEqual(inclusive.body.results, above.body.results);
  assert.equal((await search({ budgetRupees: "272.001" })).status, 400);
});

test("reject unsupported locations, client prices, missing restrictions and malformed JSON", async () => {
  for (const input of [{ city: "Unknown" }, { pricePaise: 1 }, { destination: {} },
    { allergens: null }, { diet: "unknown" }, { budgetRupees: null }]) {
    assert.equal((await search(input)).status, 400);
  }
  const malformed = await POST(new Request("http://localhost/api/search", { method: "POST", body: "{" }));
  assert.equal(malformed.status, 400);
});

test("all six cities have local results and cuisine and restaurant rating apply together", async () => {
  for (const city of ["Bengaluru", "Delhi", "Pune", "Mumbai", "Hyderabad", "Chennai"]) {
    const { status, body } = await search({ city, minSpice: 0, maxMinutes: 120, budgetRupees: 1500 });
    assert.equal(status, 200);
    assert.ok(body.results.length > 0);
    for (const match of body.results) assert.equal(catalogue.restaurants.get(match.restaurantId)!.city, city);
  }
  const filtered = await search({ cuisine: "South Indian", minRating: 4.6 });
  assert.ok(filtered.body.results.some((r: {dishId:string}) => r.dishId === "D2114"));
  for (const match of filtered.body.results) {
    const shop = catalogue.restaurants.get(match.restaurantId)!;
    assert.equal(shop.cuisine, "South Indian");
    assert.ok(shop.rating >= 4.6);
  }
  assert.equal((await search({ minRating: 5.1 })).status, 400);
});
