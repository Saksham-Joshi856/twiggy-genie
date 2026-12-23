import type { Coordinates } from "./catalogue.ts";
import { foodConflict, normalizeAllergens, type Diet, type Profile } from "./food.ts";
import {
  destinations, isCity, stricterDiet, toPaise, type City, type Preferences
} from "./preferences.ts";
import { deliveryMinutes, nonNegativeInt } from "./quote.ts";
import { distanceKm, findDishes, validateSearch, type SearchCatalogue } from "./search.ts";

export const defaultRestaurantLimit = 5;
export const maxRestaurantLimit = 20;
export const defaultDishesPerRestaurant = 5;
export const maxDishesPerRestaurant = 10;

const restaurantIdPattern = /^R\d{3}$/;
const diets: readonly Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
const budgetModes = ["under", "upTo"] as const;

export type RestaurantSearchFilters = {
  city?: string;
  cuisine?: string;
  dishName?: string;
  minRating?: number;
  minSpice?: number;
  maxMinutes?: number;
  quantity?: number;
  vegOnly?: boolean;
  diet?: Diet;
  allergens?: string[];
  budgetRupees?: string | number;
  budgetMode?: "under" | "upTo";
};

export type RestaurantSearchOptions = {
  limit?: number;
  offset?: number;
  dishesPerRestaurant?: number;
};

export type RestaurantServiceErrorCode =
  | "INVALID_INPUT"
  | "CITY_MISMATCH"
  | "UNSUPPORTED_ALLERGEN"
  | "MISSING_ALLERGEN_DATA"
  | "RESTAURANT_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "CATALOGUE_UNAVAILABLE";

export type RestaurantServiceFailure = {
  ok: false;
  error: { code: RestaurantServiceErrorCode; message: string };
};

export type RestaurantSearchQuery = {
  city: City;
  destination: Coordinates;
  cuisine?: string;
  dishName?: string;
  minRating?: number;
  minSpice?: number;
  maxMinutes?: number;
  maxPaise?: number;
  quantity?: number;
  vegOnly?: boolean;
};

export type ResolvedRestaurantSearch = {
  ok: true;
  city: City;
  destination: Coordinates;
  profile: Profile;
  query: RestaurantSearchQuery;
  options: { limit: number; offset: number; dishesPerRestaurant: number };
};

export type RestaurantDishMatch = {
  dishId: string;
  name: string;
  kind: "veg" | "egg" | "meat";
  jainFriendly: boolean;
  spiceLevel: number;
  pricePaise: number;
  totalPaise: number;
  etaMinutes: number;
  allergens: string[];
};

export type RestaurantMatch = {
  restaurantId: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  distanceKm: number;
  etaMinutes: number;
  eligibleDishCount: number;
  dishes: RestaurantDishMatch[];
};

export type RestaurantSearchSuccess = {
  ok: true;
  city: City;
  quantity: number;
  totalRestaurants: number;
  totalEligibleDishes: number;
  offset: number;
  limit: number;
  dishesPerRestaurant: number;
  restaurants: RestaurantMatch[];
};

export type RestaurantSearchOutcome = RestaurantSearchSuccess | RestaurantServiceFailure;

export type ResolvedMenuRequest = {
  ok: true;
  city: City;
  profile: Profile;
  restaurantId: string;
};

export type MenuDish = {
  dishId: string;
  name: string;
  kind: "veg" | "egg" | "meat";
  jainFriendly: boolean;
  spiceLevel: number;
  pricePaise: number;
  prepMinutes: number;
  etaMinutes: number;
  allergens: string[];
};

export type RestaurantMenu = {
  ok: true;
  restaurantId: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open: boolean;
  distanceKm: number;
  menuSize: number;
  eligibleDishCount: number;
  dishes: MenuDish[];
};

export type RestaurantMenuOutcome = RestaurantMenu | RestaurantServiceFailure;

export function restaurantFailure(
  code: RestaurantServiceErrorCode,
  message: string
): RestaurantServiceFailure {
  return { ok: false, error: { code, message } };
}

function roundKm(km: number) {
  return Math.round(km * 10) / 10;
}

/**
 * Combines the saved profile with request filters. A request can narrow diet,
 * allergens, budget and delivery time, but it can never broaden the saved
 * preferences or change the delivery city.
 */
export function resolveRestaurantSearch(
  saved: Preferences,
  filters: RestaurantSearchFilters = {},
  options: RestaurantSearchOptions = {}
): ResolvedRestaurantSearch | RestaurantServiceFailure {
  if (!filters || typeof filters !== "object") {
    return restaurantFailure("INVALID_INPUT", "Send an object with supported search filters.");
  }
  if (!isCity(saved.city) || !diets.includes(saved.diet)) {
    return restaurantFailure("INVALID_INPUT", "Select a supported city and diet in Profile.");
  }
  if (filters.city !== undefined) {
    if (!isCity(filters.city)) {
      return restaurantFailure("INVALID_INPUT", "Select a supported city.");
    }
    if (filters.city !== saved.city) {
      return restaurantFailure("CITY_MISMATCH", "Change your delivery city in Profile.");
    }
  }
  const city = saved.city;

  if (filters.diet !== undefined && !diets.includes(filters.diet)) {
    return restaurantFailure("INVALID_INPUT", "Select a supported diet.");
  }
  const diet = filters.diet === undefined ? saved.diet : stricterDiet(saved.diet, filters.diet);

  let requestedAllergens = new Set<string>();
  if (filters.allergens !== undefined) {
    const tags = normalizeAllergens(filters.allergens);
    if (tags === "UNSUPPORTED_ALLERGEN") {
      return restaurantFailure(
        "UNSUPPORTED_ALLERGEN",
        "Choose a supported allergen. Specify peanut or tree nut separately."
      );
    }
    if (tags === "MISSING_ALLERGEN_DATA") {
      return restaurantFailure(
        "MISSING_ALLERGEN_DATA",
        "Provide a list of allergens, even if it is empty."
      );
    }
    requestedAllergens = tags;
  }
  const savedAllergens = normalizeAllergens(saved.allergens);
  if (typeof savedAllergens === "string") {
    return restaurantFailure("INVALID_INPUT", "Invalid saved profile allergens.");
  }
  const allergens = [...new Set([...savedAllergens, ...requestedAllergens])];

  const { budgetRupees } = filters;
  const budgetMode = filters.budgetMode ?? (budgetRupees === undefined ? "upTo" : "under");
  if (!budgetModes.includes(budgetMode)) {
    return restaurantFailure("INVALID_INPUT", "Use under or upTo for budgetMode.");
  }
  const budgetPaise = budgetRupees === undefined ? saved.budgetPaise : toPaise(budgetRupees);
  if (
    budgetPaise === null ||
    !nonNegativeInt(budgetPaise) ||
    (budgetMode === "under" && budgetPaise === 0)
  ) {
    return restaurantFailure(
      "INVALID_INPUT",
      "Use a valid budget in rupees with up to two decimal places."
    );
  }
  const maxPaise = budgetMode === "under" ? budgetPaise - 1 : budgetPaise;
  if (maxPaise < 0) {
    return restaurantFailure(
      "INVALID_INPUT",
      "Use a valid budget in rupees with up to two decimal places."
    );
  }

  const query: RestaurantSearchQuery = {
    city,
    destination: destinations[city],
    cuisine: filters.cuisine,
    dishName: filters.dishName,
    minRating: filters.minRating,
    minSpice: filters.minSpice,
    maxMinutes: filters.maxMinutes,
    maxPaise,
    quantity: filters.quantity,
    vegOnly: filters.vegOnly
  };
  const profile: Profile = {
    diet,
    allergens,
    budgetPaise: saved.budgetPaise,
    maxDeliveryMinutes: saved.maxDeliveryMinutes
  };
  try {
    validateSearch(profile, query);
  } catch (cause) {
    if (cause instanceof RangeError) {
      return restaurantFailure("INVALID_INPUT", cause.message);
    }
    throw cause;
  }

  const input = options && typeof options === "object" ? options : {};
  const limit = input.limit ?? defaultRestaurantLimit;
  const offset = input.offset ?? 0;
  const dishesPerRestaurant = input.dishesPerRestaurant ?? defaultDishesPerRestaurant;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maxRestaurantLimit) {
    return restaurantFailure(
      "INVALID_INPUT",
      `limit must be a whole number from 1 to ${maxRestaurantLimit}.`
    );
  }
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return restaurantFailure("INVALID_INPUT", "offset must be a non-negative whole number.");
  }
  if (
    !Number.isSafeInteger(dishesPerRestaurant) ||
    dishesPerRestaurant < 1 ||
    dishesPerRestaurant > maxDishesPerRestaurant
  ) {
    return restaurantFailure(
      "INVALID_INPUT",
      `dishesPerRestaurant must be a whole number from 1 to ${maxDishesPerRestaurant}.`
    );
  }

  return {
    ok: true,
    city,
    destination: destinations[city],
    profile,
    query,
    options: { limit, offset, dishesPerRestaurant }
  };
}

/**
 * Groups the eligible dishes from findDishes by their real restaurant ID.
 * Restaurants are ranked by fastest eligible ETA, then lowest eligible total,
 * then official restaurant ID. Dishes keep the findDishes order.
 */
export function searchRestaurantsFromCatalogue(
  catalogue: SearchCatalogue,
  resolved: ResolvedRestaurantSearch
): RestaurantSearchOutcome {
  const matches = findDishes(catalogue, resolved.profile, resolved.query);
  const groups = new Map<string, RestaurantDishMatch[]>();
  for (const row of matches) {
    const shop = catalogue.restaurants.get(row.restaurantId);
    const item = catalogue.dishes.get(row.dishId);
    if (!shop || !item || !Array.isArray(item.allergens)) continue;
    if (item.kind !== "veg" && item.kind !== "egg" && item.kind !== "meat") continue;
    const dishes = groups.get(shop.id) ?? [];
    dishes.push({
      dishId: item.id,
      name: item.name,
      kind: item.kind,
      jainFriendly: item.jainFriendly,
      spiceLevel: item.spiceLevel,
      pricePaise: item.pricePaise,
      totalPaise: row.totalPaise,
      etaMinutes: row.etaMinutes,
      allergens: [...item.allergens]
    });
    groups.set(shop.id, dishes);
  }

  const ranked = [...groups.entries()]
    .map(([restaurantId, dishes]) => ({
      restaurantId,
      dishes,
      etaMinutes: dishes[0].etaMinutes,
      bestTotalPaise: dishes[0].totalPaise
    }))
    .sort((a, b) =>
      a.etaMinutes - b.etaMinutes ||
      a.bestTotalPaise - b.bestTotalPaise ||
      a.restaurantId.localeCompare(b.restaurantId)
    );

  const page = ranked.slice(resolved.options.offset, resolved.options.offset + resolved.options.limit);
  const restaurants: RestaurantMatch[] = page.map(group => {
    const shop = catalogue.restaurants.get(group.restaurantId)!;
    return {
      restaurantId: shop.id,
      name: shop.name,
      city: shop.city,
      cuisine: shop.cuisine,
      rating: shop.rating,
      distanceKm: roundKm(distanceKm(shop, resolved.destination)),
      etaMinutes: group.etaMinutes,
      eligibleDishCount: group.dishes.length,
      dishes: group.dishes.slice(0, resolved.options.dishesPerRestaurant)
    };
  });

  return {
    ok: true,
    city: resolved.city,
    quantity: resolved.query.quantity ?? 1,
    totalRestaurants: ranked.length,
    totalEligibleDishes: ranked.reduce((count, group) => count + group.dishes.length, 0),
    offset: resolved.options.offset,
    limit: resolved.options.limit,
    dishesPerRestaurant: resolved.options.dishesPerRestaurant,
    restaurants
  };
}

export function resolveMenuRequest(
  saved: Preferences,
  restaurantId: unknown
): ResolvedMenuRequest | RestaurantServiceFailure {
  if (typeof restaurantId !== "string" || !restaurantIdPattern.test(restaurantId)) {
    return restaurantFailure("INVALID_INPUT", "restaurantId must look like R001.");
  }
  if (!isCity(saved.city) || !diets.includes(saved.diet)) {
    return restaurantFailure("INVALID_INPUT", "Select a supported city and diet in Profile.");
  }
  const savedAllergens = normalizeAllergens(saved.allergens);
  if (typeof savedAllergens === "string") {
    return restaurantFailure("INVALID_INPUT", "Invalid saved profile allergens.");
  }
  return {
    ok: true,
    city: saved.city,
    restaurantId,
    profile: {
      diet: saved.diet,
      allergens: [...savedAllergens],
      budgetPaise: saved.budgetPaise,
      maxDeliveryMinutes: saved.maxDeliveryMinutes
    }
  };
}

/**
 * Returns one restaurant's real menu, filtered to dishes that pass the saved
 * diet and declared-allergen checks. Allergen tags in the output are copied
 * from the catalogue; nothing is inferred or added.
 */
export function menuFromCatalogue(
  catalogue: SearchCatalogue,
  resolved: ResolvedMenuRequest
): RestaurantMenuOutcome {
  const shop = catalogue.restaurants.get(resolved.restaurantId);
  if (!shop) {
    return restaurantFailure("RESTAURANT_NOT_FOUND", "We could not find that restaurant.");
  }
  if (shop.city.toLowerCase() !== resolved.city.toLowerCase()) {
    return restaurantFailure("CITY_MISMATCH", "This restaurant is outside your delivery city.");
  }
  if (shop.open !== true) {
    return restaurantFailure("RESTAURANT_CLOSED", "This restaurant is closed.");
  }

  const km = distanceKm(shop, destinations[resolved.city]);
  const allDishes = [...catalogue.dishes.values()].filter(item => item.restaurantId === shop.id);
  const dishes: MenuDish[] = [];
  for (const item of allDishes) {
    if (foodConflict(resolved.profile, item)) continue;
    if (!Array.isArray(item.allergens)) continue;
    if (item.kind !== "veg" && item.kind !== "egg" && item.kind !== "meat") continue;
    dishes.push({
      dishId: item.id,
      name: item.name,
      kind: item.kind,
      jainFriendly: item.jainFriendly,
      spiceLevel: item.spiceLevel,
      pricePaise: item.pricePaise,
      prepMinutes: item.prepMinutes,
      etaMinutes: deliveryMinutes(km, item.prepMinutes),
      allergens: [...item.allergens]
    });
  }
  dishes.sort((a, b) => a.dishId.localeCompare(b.dishId));

  return {
    ok: true,
    restaurantId: shop.id,
    name: shop.name,
    city: shop.city,
    cuisine: shop.cuisine,
    rating: shop.rating,
    open: shop.open,
    distanceKm: roundKm(km),
    menuSize: allDishes.length,
    eligibleDishCount: dishes.length,
    dishes
  };
}

export function findRestaurants(
  catalogue: SearchCatalogue,
  saved: Preferences,
  filters: RestaurantSearchFilters = {},
  options: RestaurantSearchOptions = {}
): RestaurantSearchOutcome {
  const resolved = resolveRestaurantSearch(saved, filters, options);
  if (!resolved.ok) return resolved;
  return searchRestaurantsFromCatalogue(catalogue, resolved);
}

export function findMenu(
  catalogue: SearchCatalogue,
  saved: Preferences,
  restaurantId: unknown
): RestaurantMenuOutcome {
  const resolved = resolveMenuRequest(saved, restaurantId);
  if (!resolved.ok) return resolved;
  return menuFromCatalogue(catalogue, resolved);
}
