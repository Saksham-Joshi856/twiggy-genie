import { test } from "node:test";
import assert from "node:assert/strict";
import type { MenuItem, Restaurant } from "../src/commerce/catalogue.ts";
import type { Preferences } from "../src/commerce/preferences.ts";
import {
  defaultDishesPerRestaurant, defaultRestaurantLimit, findMenu, findRestaurants,
  maxDishesPerRestaurant, maxRestaurantLimit,
  type RestaurantMenuOutcome, type RestaurantSearchFilters, type RestaurantSearchOutcome,
  type RestaurantServiceFailure
} from "../src/commerce/restaurants.ts";
import type { SearchCatalogue } from "../src/commerce/search.ts";

type Shop = Omit<Restaurant, "hours" | "priceBand">;
type Item = Omit<MenuItem, "rating">;

const bengaluru = { lat: 12.9716, lng: 77.5946 };
const pune = { lat: 18.5204, lng: 73.8567 };

function shop(
  id: string, name: string, city: string, cuisine: string, rating: number,
  lat: number, lng: number, open = true
): Shop {
  return { id, name, city, cuisine, rating, lat, lng, open };
}

function dish(
  id: string, restaurantId: string, name: string, kind: Item["kind"],
  jainFriendly: boolean, allergens: string[] | null, spiceLevel: number,
  pricePaise: number, prepMinutes: number
): Item {
  return { id, restaurantId, name, kind, jainFriendly, allergens, spiceLevel, pricePaise, prepMinutes };
}

function catalogue(shops: Shop[], dishes: Item[]): SearchCatalogue {
  return {
    restaurants: new Map(shops.map(s => [s.id, s])),
    dishes: new Map(dishes.map(d => [d.id, d]))
  };
}

const baseCatalogue = catalogue([
  shop("R001", "Dosa Corner", "Bengaluru", "South Indian", 4.5, bengaluru.lat, bengaluru.lng),
  shop("R002", "Pasta Place", "Bengaluru", "Italian", 4.1, 12.9716, 77.6),
  shop("R003", "Closed Cafe", "Bengaluru", "Cafe", 4.8, bengaluru.lat, bengaluru.lng, false),
  shop("R004", "Pune Kitchen", "Pune", "Maharashtrian", 4.3, pune.lat, pune.lng),
  shop("R005", "Cafe Two", "Bengaluru", "Cafe", 4.2, bengaluru.lat, bengaluru.lng),
  shop("R006", "Grill House", "Bengaluru", "North Indian", 4.4, bengaluru.lat, bengaluru.lng)
], [
  dish("D0001", "R001", "Masala Dosa", "veg", false, [], 3, 27_200, 10),
  dish("D0002", "R001", "Paneer Dosa", "veg", false, ["dairy"], 2, 32_000, 12),
  dish("D0003", "R001", "Egg Dosa", "egg", false, ["egg"], 1, 20_000, 8),
  dish("D0004", "R001", "Chicken Dosa", "meat", false, [], 4, 35_000, 14),
  dish("D0005", "R001", "Jain Idli", "veg", true, [], 0, 15_000, 6),
  dish("D0006", "R001", "Peanut Chutney Dosa", "veg", false, ["peanut"], 2, 25_000, 9),
  dish("D0007", "R001", "Mystery Dosa", "veg", false, null, 1, 18_000, 7),
  dish("D0008", "R002", "Veg Pasta", "veg", false, ["gluten"], 1, 30_000, 15),
  dish("D0009", "R002", "Cheese Pasta", "veg", false, ["gluten", "dairy"], 1, 34_000, 15),
  dish("D0010", "R003", "Closed Special", "veg", false, [], 0, 10_000, 5),
  dish("D0011", "R004", "Pune Thali", "veg", true, [], 2, 22_000, 10),
  dish("D0012", "R005", "Cafe Sandwich", "veg", false, [], 1, 16_000, 9),
  dish("D0013", "R001", "Deluxe Thali", "veg", false, [], 2, 30_001, 11),
  dish("D0014", "R006", "Grill Chicken", "meat", false, [], 4, 40_000, 8),
  dish("D0015", "R001", "Slow Dosa", "veg", false, [], 1, 20_000, 13)
]);

function user(overrides: Partial<Preferences> = {}): Preferences {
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

function expectSearch(outcome: RestaurantSearchOutcome) {
  if (!outcome.ok) assert.fail(`${outcome.error.code}: ${outcome.error.message}`);
  return outcome;
}

function expectMenu(outcome: RestaurantMenuOutcome) {
  if (!outcome.ok) assert.fail(`${outcome.error.code}: ${outcome.error.message}`);
  return outcome;
}

function expectFailure(outcome: RestaurantSearchOutcome | RestaurantMenuOutcome) {
  if (outcome.ok) assert.fail("Expected a structured error");
  return (outcome as RestaurantServiceFailure).error;
}

test("eligible dishes are grouped by real restaurant and ranked by ETA, total and ID", () => {
  const result = expectSearch(findRestaurants(baseCatalogue, user(), {}, { dishesPerRestaurant: 10 }));
  assert.deepEqual(result.restaurants.map(r => r.restaurantId), ["R001", "R005", "R002"]);
  assert.equal(result.city, "Bengaluru");
  assert.equal(result.quantity, 1);
  assert.equal(result.totalRestaurants, 3);
  assert.equal(result.totalEligibleDishes, 9);

  const dosa = result.restaurants[0];
  assert.equal(dosa.name, "Dosa Corner");
  assert.equal(dosa.city, "Bengaluru");
  assert.equal(dosa.cuisine, "South Indian");
  assert.equal(dosa.rating, 4.5);
  assert.equal(dosa.distanceKm, 0);
  assert.equal(dosa.etaMinutes, 6);
  assert.equal(dosa.eligibleDishCount, 6);
  assert.deepEqual(dosa.dishes.map(d => d.dishId), ["D0005", "D0006", "D0001", "D0013", "D0002", "D0015"]);

  const peanutDish = dosa.dishes.find(d => d.dishId === "D0006")!;
  assert.equal(peanutDish.name, "Peanut Chutney Dosa");
  assert.equal(peanutDish.kind, "veg");
  assert.equal(peanutDish.jainFriendly, false);
  assert.equal(peanutDish.spiceLevel, 2);
  assert.equal(peanutDish.pricePaise, 25_000);
  assert.equal(peanutDish.totalPaise, 25_000);
  assert.equal(peanutDish.etaMinutes, 9);
  assert.deepEqual(peanutDish.allergens, ["peanut"]);

  const allIds = result.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!allIds.includes("D0010")); // closed restaurant
  assert.ok(!result.restaurants.some(r => ["R003", "R004", "R006"].includes(r.restaurantId)));
});

test("quantity multiplies the dish total but keeps the unit price in paise", () => {
  const result = expectSearch(findRestaurants(baseCatalogue, user(), { quantity: 2 }, { dishesPerRestaurant: 10 }));
  assert.equal(result.quantity, 2);
  const dishRow = result.restaurants[0].dishes.find(d => d.dishId === "D0001")!;
  assert.equal(dishRow.pricePaise, 27_200);
  assert.equal(dishRow.totalPaise, 54_400);
  assert.equal(result.restaurants[0].restaurantId, "R001");
});

test("empty matches return no restaurants and zero counts", () => {
  const noName = expectSearch(findRestaurants(baseCatalogue, user(), { dishName: "nonexistent", minSpice: 5 }));
  assert.deepEqual(noName.restaurants, []);
  assert.equal(noName.totalRestaurants, 0);
  assert.equal(noName.totalEligibleDishes, 0);

  const tooSlow = expectSearch(findRestaurants(baseCatalogue, user(), { maxMinutes: 1 }));
  assert.deepEqual(tooSlow.restaurants, []);
  assert.equal(tooSlow.totalEligibleDishes, 0);
});

test("closed restaurants, unavailable dishes and unknown allergen data are excluded", () => {
  const result = expectSearch(findRestaurants(baseCatalogue, user(), { maxMinutes: 60 }, { dishesPerRestaurant: 10 }));
  const ids = result.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!ids.includes("D0010")); // closed restaurant
  assert.ok(!ids.includes("D0007")); // missing allergen data
  assert.ok(!ids.includes("D0003")); // egg for a vegetarian user
  assert.ok(!ids.includes("D0004")); // meat for a vegetarian user
  assert.ok(!result.restaurants.some(r => r.restaurantId === "R003"));
  assert.ok(!result.restaurants.some(r => r.restaurantId === "R006"));

  // Missing allergen data stays unavailable even with no saved allergens.
  const jain = expectSearch(findRestaurants(baseCatalogue, user({ city: "Pune", diet: "jain" }), {}, { dishesPerRestaurant: 10 }));
  assert.deepEqual(jain.restaurants.map(r => r.restaurantId), ["R004"]);
  assert.ok(!jain.restaurants[0].dishes.some(d => d.dishId === "D0007"));

  const nonveg = expectSearch(findRestaurants(baseCatalogue, user({ diet: "nonveg" }), {}, { dishesPerRestaurant: 10 }));
  assert.ok(nonveg.restaurants.some(r => r.restaurantId === "R006"));
  assert.ok(nonveg.restaurants.flatMap(r => r.dishes.map(d => d.dishId)).includes("D0004"));
});

test("menu retrieval returns the real eligible dishes sorted by dish ID with declared tags and ETA", () => {
  const menu = expectMenu(findMenu(baseCatalogue, user(), "R001"));
  assert.equal(menu.restaurantId, "R001");
  assert.equal(menu.name, "Dosa Corner");
  assert.equal(menu.city, "Bengaluru");
  assert.equal(menu.cuisine, "South Indian");
  assert.equal(menu.rating, 4.5);
  assert.equal(menu.open, true);
  assert.equal(menu.distanceKm, 0);
  assert.equal(menu.menuSize, 9);
  assert.equal(menu.eligibleDishCount, 6);
  assert.deepEqual(menu.dishes.map(d => d.dishId), ["D0001", "D0002", "D0005", "D0006", "D0013", "D0015"]);
  assert.deepEqual(menu.dishes[0], {
    dishId: "D0001", name: "Masala Dosa", kind: "veg", jainFriendly: false,
    spiceLevel: 3, pricePaise: 27_200, prepMinutes: 10, etaMinutes: 10, allergens: []
  });
  assert.deepEqual(menu.dishes.find(d => d.dishId === "D0002")!.allergens, ["dairy"]);
  assert.ok(!menu.dishes.some(d => d.dishId === "D0007")); // missing allergen data
});

test("menu ETA adds travel minutes from the saved city point", () => {
  const menu = expectMenu(findMenu(baseCatalogue, user(), "R002"));
  assert.equal(menu.distanceKm, 0.6);
  assert.equal(menu.eligibleDishCount, 2);
  assert.ok(menu.dishes.every(d => d.etaMinutes === 17)); // 15 prep + 2 travel
  assert.deepEqual(menu.dishes.find(d => d.dishId === "D0008")!.allergens, ["gluten"]);
  assert.deepEqual(menu.dishes.find(d => d.dishId === "D0009")!.allergens, ["gluten", "dairy"]);
});

test("menu applies saved diet and allergen restrictions without broadening them", () => {
  const menu = expectMenu(findMenu(baseCatalogue, user({ allergens: ["peanut", "dairy"] }), "R001"));
  assert.deepEqual(menu.dishes.map(d => d.dishId), ["D0001", "D0005", "D0013", "D0015"]);
  assert.equal(menu.menuSize, 9);
  assert.equal(menu.eligibleDishCount, 4);

  const jain = expectMenu(findMenu(baseCatalogue, user({ diet: "jain" }), "R001"));
  assert.deepEqual(jain.dishes.map(d => d.dishId), ["D0005"]);

  const eggetarian = expectMenu(findMenu(baseCatalogue, user({ diet: "eggetarian" }), "R001"));
  const eggIds = eggetarian.dishes.map(d => d.dishId);
  assert.ok(eggIds.includes("D0003"));
  assert.ok(!eggIds.includes("D0004"));

  const nonveg = expectMenu(findMenu(baseCatalogue, user({ diet: "nonveg" }), "R001"));
  assert.ok(nonveg.dishes.some(d => d.dishId === "D0004"));
});

test("menu rejects invalid and unknown restaurant IDs with structured errors", () => {
  for (const id of ["", "R1", "R0001", "D0001", " R001", "R001 ", "r001", null, 123, undefined]) {
    const error = expectFailure(findMenu(baseCatalogue, user(), id));
    assert.equal(error.code, "INVALID_INPUT", String(id));
    assert.match(error.message, /restaurantId/);
  }
  const unknown = expectFailure(findMenu(baseCatalogue, user(), "R999"));
  assert.equal(unknown.code, "RESTAURANT_NOT_FOUND");
});

test("menu reports closed and out-of-city restaurants and can return an empty eligible menu", () => {
  assert.equal(expectFailure(findMenu(baseCatalogue, user(), "R003")).code, "RESTAURANT_CLOSED");
  assert.equal(expectFailure(findMenu(baseCatalogue, user(), "R004")).code, "CITY_MISMATCH");

  const puneUser = user({ city: "Pune", diet: "jain", allergens: ["dairy"], budgetPaise: 50_000 });
  const puneMenu = expectMenu(findMenu(baseCatalogue, puneUser, "R004"));
  assert.deepEqual(puneMenu.dishes.map(d => d.dishId), ["D0011"]);

  const empty = expectMenu(findMenu(baseCatalogue, user(), "R006"));
  assert.equal(empty.open, true);
  assert.equal(empty.menuSize, 1);
  assert.equal(empty.eligibleDishCount, 0);
  assert.deepEqual(empty.dishes, []);
});

test("search diet filters reject conflicts and requests cannot broaden the saved diet", () => {
  const requestedNonveg = expectSearch(
    findRestaurants(baseCatalogue, user(), { diet: "nonveg" }, { dishesPerRestaurant: 10 })
  );
  const ids = requestedNonveg.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!ids.includes("D0003"));
  assert.ok(!ids.includes("D0004"));
  assert.ok(ids.includes("D0001"));

  const narrowedJain = expectSearch(
    findRestaurants(baseCatalogue, user(), { diet: "jain" }, { dishesPerRestaurant: 10 })
  );
  assert.deepEqual(narrowedJain.restaurants.map(r => r.restaurantId), ["R001"]);
  assert.deepEqual(narrowedJain.restaurants[0].dishes.map(d => d.dishId), ["D0005"]);

  const eggetarian = expectSearch(
    findRestaurants(baseCatalogue, user({ diet: "eggetarian" }), {}, { dishesPerRestaurant: 10 })
  );
  const eggIds = eggetarian.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(eggIds.includes("D0003"));
  assert.ok(!eggIds.includes("D0004"));
});

test("search allergen filters combine saved and requested exclusions and reject unknown labels", () => {
  const savedPeanut = user({ allergens: ["peanut"] });
  const base = expectSearch(
    findRestaurants(baseCatalogue, savedPeanut, {}, { dishesPerRestaurant: 10 })
  );
  const ids = base.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!ids.includes("D0006"));
  assert.ok(ids.includes("D0002"));

  const cleared = expectSearch(
    findRestaurants(baseCatalogue, savedPeanut, { allergens: [] }, { dishesPerRestaurant: 10 })
  );
  assert.ok(!cleared.restaurants.flatMap(r => r.dishes.map(d => d.dishId)).includes("D0006"));

  const added = expectSearch(
    findRestaurants(baseCatalogue, savedPeanut, { allergens: ["dairy"] }, { dishesPerRestaurant: 10 })
  );
  const addedIds = added.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!addedIds.includes("D0006"));
  assert.ok(!addedIds.includes("D0002"));

  const alias = expectSearch(
    findRestaurants(baseCatalogue, user(), { allergens: ["groundnut"] }, { dishesPerRestaurant: 10 })
  );
  assert.ok(!alias.restaurants.flatMap(r => r.dishes.map(d => d.dishId)).includes("D0006"));

  assert.equal(expectFailure(findRestaurants(baseCatalogue, user(), { allergens: ["nuts"] })).code, "UNSUPPORTED_ALLERGEN");
  assert.equal(expectFailure(findRestaurants(baseCatalogue, user(), { allergens: [" "] })).code, "MISSING_ALLERGEN_DATA");
  assert.equal(
    expectFailure(findRestaurants(baseCatalogue, user(), { allergens: "peanut" as unknown as string[] })).code,
    "MISSING_ALLERGEN_DATA"
  );
});

test("strict under excludes exactly ₹300 while inclusive upTo includes it", () => {
  const saved = user();
  const under = expectSearch(
    findRestaurants(baseCatalogue, saved, { budgetRupees: "300", budgetMode: "under" }, { dishesPerRestaurant: 10 })
  );
  const underIds = under.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!underIds.includes("D0008")); // exactly 30,000 paise
  assert.ok(!underIds.includes("D0013")); // 30,001 paise
  assert.ok(!underIds.includes("D0002")); // 32,000 paise
  assert.ok(underIds.includes("D0001")); // 27,200 paise

  const upTo = expectSearch(
    findRestaurants(baseCatalogue, saved, { budgetRupees: 300, budgetMode: "upTo" }, { dishesPerRestaurant: 10 })
  );
  const upToIds = upTo.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(upToIds.includes("D0008"));
  assert.ok(!upToIds.includes("D0013")); // 30,001 paise is still above the cap
  assert.ok(upToIds.includes("D0001"));
  assert.ok(!upToIds.includes("D0002"));

  const defaultMode = expectSearch(
    findRestaurants(baseCatalogue, saved, { budgetRupees: "300.00" }, { dishesPerRestaurant: 10 })
  );
  assert.deepEqual(defaultMode.restaurants, under.restaurants);

  const badBudgets: unknown[] = ["1.000", -1, null, "abc", true];
  for (const budgetRupees of badBudgets) {
    const error = expectFailure(findRestaurants(baseCatalogue, saved, { budgetRupees } as RestaurantSearchFilters));
    assert.equal(error.code, "INVALID_INPUT");
  }
  assert.equal(expectFailure(findRestaurants(baseCatalogue, saved, { budgetRupees: 0, budgetMode: "under" })).code, "INVALID_INPUT");
  const zero = expectSearch(findRestaurants(baseCatalogue, saved, { budgetRupees: 0, budgetMode: "upTo" }));
  assert.deepEqual(zero.restaurants, []);
});

test("saved budget caps wider requests and applies when the request omits a budget", () => {
  const saved = user({ budgetPaise: 30_000 });
  for (const filters of [{}, { budgetRupees: 1000 }, { budgetRupees: "1000.00", budgetMode: "upTo" as const }]) {
    const result = expectSearch(findRestaurants(baseCatalogue, saved, filters, { dishesPerRestaurant: 10 }));
    const ids = result.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
    assert.ok(ids.includes("D0008"), JSON.stringify(filters)); // exactly the saved budget
    assert.ok(!ids.includes("D0013"), JSON.stringify(filters)); // 30,001 paise
    assert.ok(!ids.includes("D0002"), JSON.stringify(filters)); // 32,000 paise
  }
  const tighter = expectSearch(
    findRestaurants(baseCatalogue, saved, { budgetRupees: 200, budgetMode: "under" }, { dishesPerRestaurant: 10 })
  );
  const tighterIds = tighter.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(!tighterIds.includes("D0008"));
  assert.ok(!tighterIds.includes("D0001"));
  assert.ok(tighterIds.includes("D0005"));
});

test("delivery limits use the smaller of the saved limit and the request", () => {
  const saved = user({ maxDeliveryMinutes: 12 });
  const atLimit = expectSearch(findRestaurants(baseCatalogue, saved, {}, { dishesPerRestaurant: 10 }));
  const ids = atLimit.restaurants.flatMap(r => r.dishes.map(d => d.dishId));
  assert.ok(ids.includes("D0002")); // ETA 12 equals the saved limit
  assert.ok(!ids.includes("D0015")); // ETA 13
  assert.ok(!ids.includes("D0008")); // ETA 17
  assert.deepEqual(atLimit.restaurants.map(r => r.restaurantId), ["R001", "R005"]);

  const looser = expectSearch(findRestaurants(baseCatalogue, saved, { maxMinutes: 60 }, { dishesPerRestaurant: 10 }));
  assert.deepEqual(looser.restaurants, atLimit.restaurants);

  const tighter = expectSearch(findRestaurants(baseCatalogue, saved, { maxMinutes: 8 }, { dishesPerRestaurant: 10 }));
  assert.deepEqual(tighter.restaurants.map(r => r.restaurantId), ["R001"]);
  assert.deepEqual(tighter.restaurants[0].dishes.map(d => d.dishId), ["D0005"]); // ETA 6 only

  const evaluation = user({ maxDeliveryMinutes: null });
  const open = expectSearch(findRestaurants(baseCatalogue, evaluation, {}, { dishesPerRestaurant: 10 }));
  assert.ok(open.restaurants.some(r => r.restaurantId === "R002")); // ETA 17 with no saved limit
  const capped = expectSearch(findRestaurants(baseCatalogue, evaluation, { maxMinutes: 8 }, { dishesPerRestaurant: 10 }));
  assert.deepEqual(capped.restaurants[0].dishes.map(d => d.dishId), ["D0005"]);
});

test("saved city constrains results and a request cannot switch cities", () => {
  const puneUser = user({ city: "Pune", diet: "jain", allergens: ["dairy"], budgetPaise: 50_000 });
  const result = expectSearch(findRestaurants(baseCatalogue, puneUser, {}, { dishesPerRestaurant: 10 }));
  assert.deepEqual(result.restaurants.map(r => r.restaurantId), ["R004"]);
  assert.equal(result.city, "Pune");

  assert.equal(expectFailure(findRestaurants(baseCatalogue, puneUser, { city: "Bengaluru" })).code, "CITY_MISMATCH");
  assert.equal(expectFailure(findRestaurants(baseCatalogue, puneUser, { city: "Unknown" })).code, "INVALID_INPUT");
  const sameCity = expectSearch(findRestaurants(baseCatalogue, puneUser, { city: "Pune" }));
  assert.ok(sameCity.restaurants.every(r => r.city === "Pune"));
});

test("invalid filters return structured INVALID_INPUT errors without throwing", () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ quantity: 0 }, /quantity/],
    [{ minSpice: 6 }, /minSpice/],
    [{ minRating: 5.1 }, /minRating/],
    [{ maxMinutes: -1 }, /maxMinutes/],
    [{ cuisine: 5 }, /cuisine/],
    [{ vegOnly: "yes" }, /vegOnly/],
    [{ dishName: 2 }, /dishName/],
    [{ diet: "seafood" }, /diet/],
    [{ city: 7 }, /city/],
    [{ budgetMode: "over" }, /budgetMode/]
  ];
  for (const [filters, pattern] of cases) {
    const error = expectFailure(
      findRestaurants(baseCatalogue, user(), filters as unknown as RestaurantSearchFilters)
    );
    assert.equal(error.code, "INVALID_INPUT", JSON.stringify(filters));
    assert.match(error.message, pattern);
  }
});

test("restaurant and dish ordering is deterministic regardless of insertion order", () => {
  const shops = [
    shop("R010", "Alpha", "Bengaluru", "Cafe", 4, bengaluru.lat, bengaluru.lng),
    shop("R011", "Beta", "Bengaluru", "Cafe", 4, bengaluru.lat, bengaluru.lng),
    shop("R012", "Gamma", "Bengaluru", "Cafe", 4, bengaluru.lat, bengaluru.lng)
  ];
  const dishes = [
    dish("D0100", "R010", "Alpha Dish", "veg", false, [], 1, 20_000, 10),
    dish("D0101", "R011", "Beta Dish", "veg", false, [], 1, 10_000, 10),
    dish("D0102", "R012", "Gamma Dish", "veg", false, [], 1, 10_000, 10),
    dish("D0103", "R010", "Alpha Same Price Earlier ID", "veg", false, [], 1, 20_000, 10),
    dish("D0104", "R010", "Alpha Same Price Later ID", "veg", false, [], 1, 20_000, 10),
    dish("D0105", "R010", "Alpha Cheapest", "veg", false, [], 1, 15_000, 10)
  ];
  const orders: [Shop[], Item[]][] = [
    [shops, dishes],
    [[...shops].reverse(), [...dishes].reverse()]
  ];
  for (const [orderedShops, orderedDishes] of orders) {
    const result = expectSearch(
      findRestaurants(catalogue([...orderedShops], [...orderedDishes]), user(), {}, { dishesPerRestaurant: 10 })
    );
    assert.deepEqual(result.restaurants.map(r => r.restaurantId), ["R011", "R012", "R010"]);
    assert.deepEqual(
      result.restaurants.find(r => r.restaurantId === "R010")!.dishes.map(d => d.dishId),
      ["D0105", "D0100", "D0103", "D0104"]
    );
  }
});

test("result limits paginate restaurants and dishes deterministically", () => {
  const page1 = expectSearch(findRestaurants(baseCatalogue, user(), {}, { limit: 1, offset: 0, dishesPerRestaurant: 1 }));
  assert.equal(page1.totalRestaurants, 3);
  assert.equal(page1.totalEligibleDishes, 9);
  assert.equal(page1.limit, 1);
  assert.equal(page1.offset, 0);
  assert.equal(page1.dishesPerRestaurant, 1);
  assert.deepEqual(page1.restaurants.map(r => r.restaurantId), ["R001"]);
  assert.equal(page1.restaurants[0].eligibleDishCount, 6);
  assert.deepEqual(page1.restaurants[0].dishes.map(d => d.dishId), ["D0005"]);

  const page2 = expectSearch(findRestaurants(baseCatalogue, user(), {}, { limit: 1, offset: 1, dishesPerRestaurant: 10 }));
  assert.deepEqual(page2.restaurants.map(r => r.restaurantId), ["R005"]);
  assert.equal(page2.restaurants[0].dishes[0].dishId, "D0012");

  const page3 = expectSearch(findRestaurants(baseCatalogue, user(), {}, { limit: 1, offset: 2 }));
  assert.deepEqual(page3.restaurants.map(r => r.restaurantId), ["R002"]);

  const past = expectSearch(findRestaurants(baseCatalogue, user(), {}, { offset: 3 }));
  assert.deepEqual(past.restaurants, []);
  assert.equal(past.totalRestaurants, 3);

  const defaults = expectSearch(findRestaurants(baseCatalogue, user(), {}));
  assert.equal(defaults.limit, defaultRestaurantLimit);
  assert.equal(defaults.dishesPerRestaurant, defaultDishesPerRestaurant);
  assert.equal(defaults.restaurants.length, 3);

  const invalid: [object, RegExp][] = [
    [{ limit: 0 }, /limit/],
    [{ limit: maxRestaurantLimit + 1 }, /limit/],
    [{ limit: 1.5 }, /limit/],
    [{ offset: -1 }, /offset/],
    [{ offset: 0.5 }, /offset/],
    [{ dishesPerRestaurant: 0 }, /dishesPerRestaurant/],
    [{ dishesPerRestaurant: maxDishesPerRestaurant + 1 }, /dishesPerRestaurant/]
  ];
  for (const [options, pattern] of invalid) {
    const error = expectFailure(findRestaurants(baseCatalogue, user(), {}, options));
    assert.equal(error.code, "INVALID_INPUT");
    assert.match(error.message, pattern);
  }
});
