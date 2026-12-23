import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import type { Preferences } from "../src/commerce/preferences.ts";
import type {
  RestaurantMenuOutcome, RestaurantSearchOutcome, RestaurantServiceFailure
} from "../src/commerce/restaurants.ts";
import { getMenu, searchRestaurants } from "../src/lib/restaurants.ts";
import { mapMenus } from "../src/lib/search-catalogue.ts";

type MenuRow = Parameters<typeof mapMenus>[0][number];
type MenuDishRow = MenuRow["dishes"][number];

function row(
  id: string,
  options: { city?: string; open?: boolean; dishes?: MenuDishRow[] } = {}
): MenuRow {
  const city = options.city ?? "Bengaluru";
  return {
    id,
    name: "Shop " + id,
    city,
    cuisine: "South Indian",
    open: options.open ?? true,
    lat: city === "Pune" ? 18.5204 : 12.9716,
    lng: city === "Pune" ? 73.8567 : 77.5946,
    rating: 4.4,
    dishes: options.dishes ?? []
  };
}

function dish(
  id: string,
  restaurantId: string,
  overrides: Partial<MenuDishRow> = {}
): MenuDishRow {
  return {
    id,
    restaurantId,
    name: "Dish " + id,
    kind: "veg",
    jainFriendly: false,
    allergens: [],
    spiceLevel: 1,
    pricePaise: 20_000,
    prepMinutes: 10,
    ...overrides
  };
}

function profile(overrides: Partial<Preferences> = {}): Preferences {
  return {
    city: "Bengaluru",
    deliveryAddress: "Bengaluru demo delivery point",
    diet: "veg",
    allergens: [],
    budgetPaise: 100_000,
    maxDeliveryMinutes: 30,
    ...overrides
  };
}

function fakeDb(rows: MenuRow[], failure?: Error) {
  const calls = { search: 0, existence: 0, cities: [] as string[], menu: [] as string[] };
  const db = {
    restaurant: {
      async findMany(args: { where: { city: string; open: boolean } }) {
        calls.search++;
        calls.cities.push(args.where.city);
        if (failure) throw failure;
        return rows.filter(r => r.city === args.where.city && r.open === args.where.open);
      },
      async findUnique(args: { where: { id: string } }) {
        calls.menu.push(args.where.id);
        if (failure) throw failure;
        return rows.find(r => r.id === args.where.id) ?? null;
      }
    },
    dish: {
      async findFirst() {
        calls.existence++;
        if (failure) throw failure;
        return null;
      }
    }
  } as unknown as PrismaClient;
  return { db, calls };
}

function expectFailure(outcome: RestaurantSearchOutcome | RestaurantMenuOutcome) {
  if (outcome.ok) assert.fail("Expected a structured error");
  return (outcome as RestaurantServiceFailure).error;
}

test("search service reads the saved city and validates before touching the database", async () => {
  const rows = [
    row("R001", {
      dishes: [
        dish("D0001", "R001", { name: "Masala Dosa", pricePaise: 27_200 }),
        dish("D0002", "R001", { name: "Egg Dosa", kind: "egg", allergens: ["egg"] })
      ]
    }),
    row("R002", {
      dishes: [dish("D0003", "R002", { name: "Veg Pasta", pricePaise: 30_000, prepMinutes: 15 })]
    }),
    row("R003", { open: false, dishes: [dish("D0004", "R003", { name: "Closed Dish" })] })
  ];
  const { db, calls } = fakeDb(rows);

  const outcome = await searchRestaurants(db, profile(), {}, { dishesPerRestaurant: 10 });
  if (!outcome.ok) assert.fail(`${outcome.error.code}: ${outcome.error.message}`);
  assert.equal(calls.search, 1);
  assert.deepEqual(calls.cities, ["Bengaluru"]);
  assert.deepEqual(outcome.restaurants.map(r => r.restaurantId), ["R001", "R002"]);
  assert.deepEqual(outcome.restaurants[0].dishes.map(d => d.dishId), ["D0001"]);
  assert.equal(outcome.restaurants[0].name, "Shop R001");
  assert.equal(outcome.totalEligibleDishes, 2);

  // Invalid input and a city switch never reach the database.
  assert.equal(expectFailure(await searchRestaurants(db, profile(), { allergens: ["nuts"] })).code, "UNSUPPORTED_ALLERGEN");
  assert.equal(expectFailure(await searchRestaurants(db, profile(), { city: "Pune" })).code, "CITY_MISMATCH");
  assert.equal(expectFailure(await searchRestaurants(db, profile(), { minSpice: 6 })).code, "INVALID_INPUT");
  assert.equal(calls.search, 1);

  // Invalid and unavailable menu requests also fail before an unnecessary read.
  assert.equal(expectFailure(await getMenu(db, profile(), "D0001")).code, "INVALID_INPUT");
  assert.equal(calls.menu.length, 0);
  assert.equal(expectFailure(await getMenu(db, profile(), "R003")).code, "RESTAURANT_CLOSED");
  assert.deepEqual(calls.menu, ["R003"]);
});

test("menu service reads one restaurant and applies saved diet and allergen restrictions", async () => {
  const rows = [
    row("R001", {
      dishes: [
        dish("D0001", "R001", { name: "Masala Dosa", pricePaise: 27_200, spiceLevel: 3 }),
        dish("D0002", "R001", { name: "Paneer Dosa", allergens: ["dairy"], pricePaise: 32_000, prepMinutes: 12 }),
        dish("D0003", "R001", { name: "Egg Dosa", kind: "egg", allergens: ["egg"] })
      ]
    }),
    row("R004", {
      city: "Pune",
      dishes: [dish("D0011", "R004", { name: "Pune Thali", pricePaise: 22_000, jainFriendly: true })]
    })
  ];
  const { db, calls } = fakeDb(rows);

  const outcome = await getMenu(db, profile({ allergens: ["dairy"] }), "R001");
  if (!outcome.ok) assert.fail(`${outcome.error.code}: ${outcome.error.message}`);
  assert.deepEqual(calls.menu, ["R001"]);
  assert.equal(outcome.name, "Shop R001");
  assert.equal(outcome.menuSize, 3);
  assert.equal(outcome.eligibleDishCount, 1);
  assert.deepEqual(outcome.dishes.map(d => d.dishId), ["D0001"]);
  assert.equal(outcome.dishes[0].etaMinutes, 10);

  assert.equal(expectFailure(await getMenu(db, profile(), "R999")).code, "RESTAURANT_NOT_FOUND");
  assert.equal(expectFailure(await getMenu(db, profile(), "R004")).code, "CITY_MISMATCH");

  const puneMenu = await getMenu(db, profile({ city: "Pune", diet: "jain" }), "R004");
  if (!puneMenu.ok) assert.fail(`${puneMenu.error.code}: ${puneMenu.error.message}`);
  assert.equal(puneMenu.dishes[0].dishId, "D0011");
});

test("catalogue failures, empty databases and malformed rows fail closed with a safe error", async () => {
  const secret = new Error("postgresql://user:secret@db.internal:5432/neondb failed");
  const failing = fakeDb([row("R001", { dishes: [dish("D0001", "R001")] })], secret);
  for (const outcome of [
    await searchRestaurants(failing.db, profile()),
    await getMenu(failing.db, profile(), "R001")
  ]) {
    const error = expectFailure(outcome);
    assert.equal(error.code, "CATALOGUE_UNAVAILABLE");
    assert.equal(error.message, "The catalogue is temporarily unavailable. Please try again.");
    assert.doesNotMatch(error.message, /postgresql|secret|db\.internal|neondb/i);
  }

  const empty = fakeDb([]);
  assert.equal(expectFailure(await searchRestaurants(empty.db, profile())).code, "CATALOGUE_UNAVAILABLE");
  assert.equal(empty.calls.search, 1);
  assert.equal(empty.calls.existence, 1);

  const malformed = fakeDb([{ ...row("R001", { dishes: [dish("D0001", "R001")] }), lat: NaN }]);
  assert.equal(expectFailure(await searchRestaurants(malformed.db, profile())).code, "CATALOGUE_UNAVAILABLE");
  assert.equal(expectFailure(await getMenu(malformed.db, profile(), "R001")).code, "CATALOGUE_UNAVAILABLE");
});
