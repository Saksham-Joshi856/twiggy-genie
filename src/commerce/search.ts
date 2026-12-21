import type { Catalogue, Coordinates } from "./catalogue.ts";
import type { Profile } from "./food.ts";
import { quoteCart } from "./quote.ts";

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

// Great-circle distance between two coordinates on a spherical Earth.
export function distanceKm(a: Coordinates, b: Coordinates) {
  for (const point of [a, b]) {
    if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 ||
        !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) {
      throw new RangeError("Invalid delivery coordinates");
    }
  }
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function findDishes(catalogue: Catalogue, user: Profile, query: Search) {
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
  return results.sort((a, b) => a.etaMinutes - b.etaMinutes || a.totalPaise - b.totalPaise);
}
