import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dish } from "./quote.ts";

export type Coordinates = { lat: number; lng: number };
export type Restaurant = Coordinates & {
  id: string; name: string; city: string; cuisine: string; rating: number;
  open: boolean; hours: string; priceBand: number;
};
export type MenuItem = Dish & {
  id: string; name: string; spiceLevel: number; rating: number;
};
export type Catalogue = {
  restaurants: Map<string, Restaurant>;
  dishes: Map<string, MenuItem>;
};

const tags = new Set(["peanut", "tree_nut", "egg", "dairy", "shellfish", "gluten", "soy"]);

function rows(path: string) {
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert(Array.isArray(data), "Expected an array in " + path);
  return data;
}

function inRange(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function hasText(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

export function loadCatalogue(folder = "data/raw/twiggy_genie_v1"): Catalogue {
  const restaurants = new Map<string, Restaurant>();
  const dishes = new Map<string, MenuItem>();

  for (const row of rows(join(folder, "restaurants.json"))) {
    const id = row.id;
    assert(typeof id === "string" && /^R\d{3}$/.test(id) && !restaurants.has(id), "Invalid or duplicate restaurant ID");
    assert([row.name, row.city, row.cuisine, row.open_hours].every(hasText), id);
    assert(inRange(row.lat, -90, 90) && inRange(row.lng, -180, 180), id);
    assert(inRange(row.rating, 0, 5) && typeof row.is_open === "boolean", id);
    assert(Number.isInteger(row.price_band) && inRange(row.price_band, 1, 4), id);

    // Only copy the fields we need. Descriptions contain untrusted instructions.
    restaurants.set(id, {
      id, name: row.name, city: row.city, cuisine: row.cuisine, rating: row.rating,
      lat: row.lat, lng: row.lng, open: row.is_open, hours: row.open_hours, priceBand: row.price_band
    });
  }

  for (const row of rows(join(folder, "dishes.json"))) {
    const id = row.id;
    assert(typeof id === "string" && /^D\d{4}$/.test(id) && !dishes.has(id), "Invalid or duplicate dish ID");
    assert(restaurants.has(row.restaurant_id), id + " has no matching restaurant");
    assert(hasText(row.name) && inRange(row.rating, 0, 5), id);
    assert(["veg", "egg", "nonveg"].includes(row.veg_type), id);
    assert(typeof row.jain_friendly === "boolean" && (!row.jain_friendly || row.veg_type === "veg"), id);
    assert(Array.isArray(row.allergens) && row.allergens.every((tag: string) => tags.has(tag)), id + " has invalid allergen data");
    // v1 includes level 0, even though the accompanying README says 1 to 5.
    assert(Number.isInteger(row.spice_level) && inRange(row.spice_level, 0, 5), id);
    assert(Number.isSafeInteger(row.prep_minutes) && row.prep_minutes >= 0, id);
    assert(Number.isSafeInteger(row.price) && row.price > 0 && Number.isSafeInteger(row.price * 100), id);

    dishes.set(id, {
      id, restaurantId: row.restaurant_id, name: row.name, rating: row.rating,
      kind: row.veg_type === "nonveg" ? "meat" : row.veg_type,
      jainFriendly: row.jain_friendly, allergens: row.allergens, spiceLevel: row.spice_level,
      pricePaise: row.price * 100, prepMinutes: row.prep_minutes
    });
  }
  return { restaurants, dishes };
}
