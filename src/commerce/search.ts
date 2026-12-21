import type { Coordinates, MenuItem, Restaurant } from "./catalogue.ts";
import { normalizeAllergens, type Profile } from "./food.ts";
import { nonNegativeInt, quoteCart } from "./quote.ts";

// Both the full offline Catalogue and the smaller database projection fit here.
export type SearchCatalogue = {
  restaurants: ReadonlyMap<string, Omit<Restaurant, "hours" | "priceBand">>;
  dishes: ReadonlyMap<string, Omit<MenuItem, "rating">>;
};

type Search = {
  city: string;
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

function validateCoordinates(point: Coordinates) {
  if (!point) throw new RangeError("Delivery destination is required");
  if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90) {
    throw new RangeError("lat must be between -90 and 90");
  }
  if (!Number.isFinite(point.lng) || Math.abs(point.lng) > 180) {
    throw new RangeError("lng must be between -180 and 180");
  }
}

// Also called by the API before it requests any database records.
export function validateSearch(user: Profile, query: Search) {
  if (typeof query?.city !== "string" || !query.city.trim()) {
    throw new RangeError("city must be a non-empty string");
  }
  validateCoordinates(query.destination);
  if (query.cuisine !== undefined && typeof query.cuisine !== "string") {
    throw new RangeError("cuisine must be a string");
  }
  if (query.dishName !== undefined && typeof query.dishName !== "string") {
    throw new RangeError("dishName must be a string");
  }
  if (query.vegOnly !== undefined && typeof query.vegOnly !== "boolean") {
    throw new RangeError("vegOnly must be a boolean");
  }
  const { quantity, minSpice, minRating, maxPaise, maxMinutes } = query;
  if (quantity !== undefined && (!Number.isSafeInteger(quantity) || quantity <= 0)) {
    throw new RangeError("quantity must be a positive safe integer");
  }
  if (minSpice !== undefined && (!Number.isInteger(minSpice) || minSpice < 0 || minSpice > 5)) {
    throw new RangeError("minSpice must be an integer from 0 to 5");
  }
  if (minRating !== undefined && (!Number.isFinite(minRating) || minRating < 0 || minRating > 5)) {
    throw new RangeError("minRating must be between 0 and 5");
  }
  if (maxPaise !== undefined && !nonNegativeInt(maxPaise)) {
    throw new RangeError("maxPaise must be a non-negative safe integer");
  }
  if (maxMinutes !== undefined && !nonNegativeInt(maxMinutes)) {
    throw new RangeError("maxMinutes must be a non-negative safe integer");
  }
  if (!nonNegativeInt(user.budgetPaise)) {
    throw new RangeError("budgetPaise must be a non-negative safe integer");
  }
  const allergies = normalizeAllergens(user.allergens);
  if (typeof allergies === "string") {
    throw new RangeError("Invalid profile allergens (" + allergies + ")");
  }
}

// Great-circle distance between two coordinates on a spherical Earth.
export function distanceKm(a: Coordinates, b: Coordinates) {
  validateCoordinates(a);
  validateCoordinates(b);
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function findDishes(catalogue: SearchCatalogue, user: Profile, query: Search) {
  validateSearch(user, query);
  const results = [];
  const city = query.city.trim().toLowerCase();
  const name = query.dishName?.trim().toLowerCase();
  const cuisine = query.cuisine?.trim().toLowerCase();
  const distances = new Map<string, number>();
  for (const shop of catalogue.restaurants.values()) {
    if (!shop.open || shop.city.toLowerCase() !== city) continue;
    if (cuisine && shop.cuisine.toLowerCase() !== cuisine) continue;
    if (shop.rating < (query.minRating ?? 0)) continue;
    distances.set(shop.id, distanceKm(shop, query.destination));
  }

  for (const item of catalogue.dishes.values()) {
    const km = distances.get(item.restaurantId);
    if (km === undefined || item.spiceLevel < (query.minSpice ?? 0)) continue;
    if (query.vegOnly && item.kind !== "veg") continue;
    if (name && !item.name.toLowerCase().includes(name)) continue;

    // Reuse the cart rules so a suggestion meets the same constraints as a quote.
    const shop = catalogue.restaurants.get(item.restaurantId)!;
    const quote = quoteCart(user, { ...shop, distanceKm: km },
      [{ dish: item, quantity: query.quantity ?? 1 }], query);
    if (quote.error) continue;
    results.push({
      dishId: item.id, dish: item.name, restaurantId: shop.id, restaurant: shop.name,
      totalPaise: quote.totalPaise, etaMinutes: quote.etaMinutes, spiceLevel: item.spiceLevel
    });
  }
  return results.sort((a, b) => a.etaMinutes - b.etaMinutes || a.totalPaise - b.totalPaise
    || a.dishId.localeCompare(b.dishId));
}
