import type { PrismaClient } from "../generated/prisma/client.ts";
import type { Preferences } from "../commerce/preferences.ts";
import type { SearchCatalogue } from "../commerce/search.ts";
import {
  menuFromCatalogue,
  resolveMenuRequest,
  resolveRestaurantSearch,
  restaurantFailure,
  searchRestaurantsFromCatalogue,
  type RestaurantMenuOutcome,
  type RestaurantSearchFilters,
  type RestaurantSearchOptions,
  type RestaurantSearchOutcome
} from "../commerce/restaurants.ts";
import { readRestaurantMenu, readSearchCatalogue } from "./search-catalogue.ts";

const catalogueUnavailable = () =>
  restaurantFailure(
    "CATALOGUE_UNAVAILABLE",
    "The catalogue is temporarily unavailable. Please try again."
  );

/**
 * Reusable restaurant search for future MCP tools. The authenticated owner's
 * profile is the only source of identity; no caller-supplied user ID is read.
 */
export async function searchRestaurants(
  db: PrismaClient,
  profile: Preferences,
  filters: RestaurantSearchFilters = {},
  options: RestaurantSearchOptions = {}
): Promise<RestaurantSearchOutcome> {
  const resolved = resolveRestaurantSearch(profile, filters, options);
  if (!resolved.ok) return resolved;

  let catalogue: SearchCatalogue;
  try {
    catalogue = await readSearchCatalogue(db, resolved.city);
  } catch {
    return catalogueUnavailable();
  }
  try {
    return searchRestaurantsFromCatalogue(catalogue, resolved);
  } catch {
    return catalogueUnavailable();
  }
}

/**
 * Reusable menu retrieval for future MCP tools. Returns a structured error
 * for invalid, unknown, closed or out-of-city restaurants.
 */
export async function getMenu(
  db: PrismaClient,
  profile: Preferences,
  restaurantId: unknown
): Promise<RestaurantMenuOutcome> {
  const resolved = resolveMenuRequest(profile, restaurantId);
  if (!resolved.ok) return resolved;

  let catalogue: SearchCatalogue | null;
  try {
    catalogue = await readRestaurantMenu(db, resolved.restaurantId);
  } catch {
    return catalogueUnavailable();
  }
  if (!catalogue) {
    return restaurantFailure("RESTAURANT_NOT_FOUND", "We could not find that restaurant.");
  }
  try {
    return menuFromCatalogue(catalogue, resolved);
  } catch {
    return catalogueUnavailable();
  }
}
