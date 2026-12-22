import { test } from "node:test";
import assert from "node:assert/strict";
import { handleSearch } from "../src/app/api/search/handler.ts";
import { mapMenus } from "../src/lib/search-catalogue.ts";

const menu: Parameters<typeof mapMenus>[0][number] = {
  id: "R001", name: "Cafe", city: "Bengaluru", cuisine: "South Indian",
  open: true, lat: 12.9716, lng: 77.5946, rating: 4,
  dishes: [{
    id: "D0001", restaurantId: "R001", name: "Dosa", kind: "veg", jainFriendly: false,
    allergens: [], spiceLevel: 0, pricePaise: 30_000, prepMinutes: 10
  }]
};
const dish = menu.dishes[0];

function request(changes = {}) {
  return new Request("http://localhost/api/search", {
    method: "POST", body: JSON.stringify({
      city: "Bengaluru", diet: "veg", allergens: [], budgetRupees: 300, budgetMode: "upTo",
      maxMinutes: 10, minSpice: 0, ...changes
    })
  });
}

test("database failures return a safe 503 without a filesystem fallback", async () => {
  const response = await handleSearch(request(), async () => {
    throw new Error("Prisma connection failed at " + process.cwd());
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: {
    code: "CATALOGUE_UNAVAILABLE", message: "The catalogue is temporarily unavailable. Please try again."
  } });
});

test("invalid fields and numeric ranges never call the catalogue provider", async () => {
  let reads = 0;
  for (const invalid of [
    { quantity: 0 }, { quantity: 0.5 }, { quantity: Number.MAX_SAFE_INTEGER + 1 },
    { minSpice: -1 }, { minSpice: 5.1 }, { maxMinutes: -1 }, { maxMinutes: 1.2 },
    { budgetRupees: "1.000" }, { budgetMode: "over" }, { dishName: 2 }, { diet: null },
    { city: "Unknown" }, { allergens: ["nuts"] }, { lat: 12 }
  ]) {
    const response = await handleSearch(request(invalid), async () => {
      reads++;
      return mapMenus([]);
    });
    assert.equal(response.status, 400);
  }
  assert.equal(reads, 0);
});

test("mapped PostgreSQL records retain paise, IDs and zero spice without any raw files", async () => {
  const root = process.cwd();
  try {
    process.chdir("test");
    const response = await handleSearch(request(), async city => {
      assert.equal(city, "Bengaluru");
      return mapMenus([menu]);
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { results: [{
      dishId: "D0001", dish: "Dosa", kind: "veg", restaurantId: "R001", restaurant: "Cafe",
      etaMinutes: 10, totalPaise: 30_000, spiceLevel: 0
    }] });
  } finally {
    process.chdir(root);
  }
});

test("invalid structured fields make the catalogue unavailable", async () => {
  for (const edit of [
    { allergens: null }, { allergens: undefined }, { allergens: ["nuts"] }, { kind: "unknown" },
    { pricePaise: 0 }, { restaurantId: "R002" }, { spiceLevel: 6 }, { prepMinutes: -1 },
    { jainFriendly: true, kind: "meat" }
  ]) {
    // Simulate malformed records even when the generated Prisma types exclude them.
    const row = { ...dish, ...edit } as typeof dish;
    const response = await handleSearch(request(), async () => mapMenus([{ ...menu, dishes: [row] }]));
    assert.equal(response.status, 503);
  }
  assert.throws(() => mapMenus([{ ...menu, lat: NaN }]));
  assert.throws(() => mapMenus([{ ...menu, dishes: [] }]));
});

test("closed shops, incompatible diets, aliases and strict budgets yield valid empty results", async () => {
  for (const [filters, menus] of [
    [{}, []],
    [{}, [{ ...menu, open: false }]],
    [{ diet: "jain" }, [menu]],
    [{ diet: "veg" }, [{ ...menu, dishes: [{ ...dish, kind: "meat" }] }]],
    [{ allergens: [" SOYA "] }, [{ ...menu, dishes: [{ ...dish, allergens: ["soy"] }] }]],
    [{ budgetMode: "under" }, [menu]]
  ] satisfies [object, typeof menu[]][]) {
    const response = await handleSearch(request(filters), async () => mapMenus(menus));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { results: [] });
  }
});

test("equal ETA and price are ordered by dish ID regardless of database row order", async () => {
  const second = { ...dish, id: "D0002" };
  for (const dishes of [[second, dish], [dish, second]]) {
    const response = await handleSearch(request(), async () => mapMenus([{ ...menu, dishes }]));
    const { results } = await response.json();
    assert.deepEqual(results.map((r: { dishId: string }) => r.dishId), ["D0001", "D0002"]);
  }
});

test("unexpected search errors return a safe 500", async () => {
  const catalogue = mapMenus([menu]);
  const response = await handleSearch(request(), async () => ({
    ...catalogue, get dishes(): typeof catalogue.dishes { throw new Error("private detail"); }
  }));
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: {
    code: "SEARCH_FAILED", message: "Search is unavailable. Please try again."
  } });
});
