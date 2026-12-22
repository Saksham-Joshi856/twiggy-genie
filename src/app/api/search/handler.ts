import { normalizeAllergens, type Profile } from "../../../commerce/food.ts";
import { findDishes, validateSearch, type SearchCatalogue } from "../../../commerce/search.ts";

import { destinations, isCity, stricterDiet, toPaise } from "../../../commerce/preferences.ts";
import { authenticate } from "../../../auth/handlers.ts";
import type { AccountStore, Identity } from "../../../auth/store.ts";

const fields = ["city", "cuisine", "minRating", "dishName", "diet", "allergens", "budgetRupees", "budgetMode", "maxMinutes", "minSpice", "quantity"];

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handleSearch(request: Request, getCatalogue: (city: string) => Promise<SearchCatalogue>, store?: AccountStore) {
  const body: unknown = await request.json().catch(() => null);
  if (!isObject(body) || Object.keys(body).some(key => !fields.includes(key))) {
    return error(400, "INVALID_INPUT", "Send a JSON object with supported search fields.");
  }

  let owner: Identity | null | undefined;
  try {
    owner = store && await authenticate(request, store);
  } catch {
    return error(503, "ACCOUNT_UNAVAILABLE", "Could not load your saved preferences.");
  }
  if (owner === null) return error(401, "INVALID_SESSION", "Please sign in again.");
  const saved = owner?.profile;
  const {
    city = saved?.city, diet = saved?.diet, allergens = saved?.allergens,
    cuisine, minRating, dishName, quantity, minSpice = saved ? 0 : undefined, maxMinutes,
    budgetMode = saved && body.budgetRupees === undefined ? "upTo" : "under"
  } = body;
  if (!isCity(city)) {
    return error(400, "INVALID_INPUT", "Select a supported city.");
  }
  if (diet !== "veg" && diet !== "jain" && diet !== "eggetarian" && diet !== "nonveg") {
    return error(400, "INVALID_INPUT", "Select a supported diet.");
  }
  const tags = normalizeAllergens(allergens);
  if (tags === "UNSUPPORTED_ALLERGEN") {
    return error(400, tags, "Choose a supported allergen. Specify peanut or tree nut separately.");
  }
  if (tags === "MISSING_ALLERGEN_DATA") {
    return error(400, "MISSING_ALLERGEN_DATA", "Provide a list of allergens, even if it is empty.");
  }
  const budgetPaise = saved && body.budgetRupees === undefined ? saved.budgetPaise : toPaise(body.budgetRupees);
  if (budgetPaise === null || (budgetMode !== "under" && budgetMode !== "upTo") ||
      (budgetMode === "under" && budgetPaise === 0)) {
    return error(400, "INVALID_INPUT", "Use a valid budget in rupees with up to two decimal places.");
  }
  if ((cuisine !== undefined && typeof cuisine !== "string") ||
      (minRating !== undefined && typeof minRating !== "number") ||
      typeof minSpice !== "number" ||
      (typeof maxMinutes !== "number" && !(saved && maxMinutes === undefined)) ||
      (quantity !== undefined && typeof quantity !== "number") ||
      (dishName !== undefined && typeof dishName !== "string")) {
    return error(400, "INVALID_INPUT", "Check dishName, quantity, minSpice and maxMinutes.");
  }

  if (saved && city !== saved.city) return error(400, "CITY_MISMATCH", "Change your delivery city in Profile.");
  const profile: Profile = {
    diet: saved ? stricterDiet(diet, saved.diet) : diet,
    allergens: [...new Set([...tags, ...(saved?.allergens ?? [])])],
    budgetPaise: saved?.budgetPaise ?? budgetPaise,
    maxDeliveryMinutes: saved?.maxDeliveryMinutes
  };
  const query = {
    city, destination: destinations[city], cuisine, minRating, dishName, quantity, minSpice, maxMinutes,
    maxPaise: budgetMode === "under" ? budgetPaise - 1 : budgetPaise
  };

  try {
    validateSearch(profile, query);
  } catch (cause) {
    if (cause instanceof RangeError) {
      return error(400, "INVALID_INPUT", cause.message);
    }
    return error(500, "SEARCH_FAILED", "Search is unavailable. Please try again.");
  }

  let catalogue: SearchCatalogue;
  try {
    catalogue = await getCatalogue(city);
  } catch {
    return error(503, "CATALOGUE_UNAVAILABLE", "The catalogue is temporarily unavailable. Please try again.");
  }

  try {
    const results = findDishes(catalogue, profile, query);
    return Response.json({ results: results.map(row => ({
      ...row, kind: catalogue.dishes.get(row.dishId)!.kind
    })) });
  } catch {
    return error(500, "SEARCH_FAILED", "Search is unavailable. Please try again.");
  }
}
