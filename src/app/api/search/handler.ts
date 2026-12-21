import { normalizeAllergens, type Profile } from "../../../commerce/food.ts";
import { findDishes, validateSearch, type SearchCatalogue } from "../../../commerce/search.ts";

const destination = { lat: 12.9716, lng: 77.5946 };
const fields = ["city", "dishName", "diet", "allergens", "budgetRupees", "budgetMode", "maxMinutes", "minSpice", "quantity"];

function error(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

// Read decimal digits directly so values like 19.99 never lose a paisa.
function toPaise(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const amount = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return null;
  const [rupees, fraction = ""] = amount.split(".");
  const paise = Number(rupees + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handleSearch(request: Request, getCatalogue: (city: string) => Promise<SearchCatalogue>) {
  const body: unknown = await request.json().catch(() => null);
  if (!isObject(body) || Object.keys(body).some(key => !fields.includes(key))) {
    return error(400, "INVALID_INPUT", "Send a JSON object with supported search fields.");
  }

  const { city, diet, allergens, dishName, quantity, minSpice, maxMinutes, budgetMode = "under" } = body;
  if (city !== "Bengaluru") {
    return error(400, "INVALID_INPUT", "Only the Bengaluru demo location is available.");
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
  const budgetPaise = toPaise(body.budgetRupees);
  if (budgetPaise === null || (budgetMode !== "under" && budgetMode !== "upTo") ||
      (budgetMode === "under" && budgetPaise === 0)) {
    return error(400, "INVALID_INPUT", "Use a valid budget in rupees with up to two decimal places.");
  }
  if (typeof minSpice !== "number" || typeof maxMinutes !== "number" ||
      (quantity !== undefined && typeof quantity !== "number") ||
      (dishName !== undefined && typeof dishName !== "string")) {
    return error(400, "INVALID_INPUT", "Check dishName, quantity, minSpice and maxMinutes.");
  }

  const profile: Profile = { diet, allergens: [...tags], budgetPaise };
  const query = {
    city, destination, dishName, quantity, minSpice, maxMinutes,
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
