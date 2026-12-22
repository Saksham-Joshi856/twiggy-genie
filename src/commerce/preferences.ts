import { normalizeAllergens, type Diet, type Profile } from "./food.ts";

// Use a reproducible demo point for each city until we have address geocoding.
export const destinations = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 }
};

export const allergenLabels = {
  peanut: "Peanut", tree_nut: "Tree nut", dairy: "Dairy", egg: "Egg",
  soy: "Soy", gluten: "Gluten", shellfish: "Shellfish"
};
export const dietLabels = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };

export const defaultDeliveryMinutes = 60;
export const maxDeliveryWindow = 1440;

export function validDeliveryMinutes(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxDeliveryWindow;
}

export type City = keyof typeof destinations;
export type Preferences = Omit<Profile, "allergens"> & {
  city: City;
  deliveryAddress: string;
  maxDeliveryMinutes: number | null;
  allergens: (keyof typeof allergenLabels)[];
};
export type Viewer = { name: string; profile: Preferences };

export function isCity(value: unknown): value is City {
  return typeof value === "string" && Object.hasOwn(destinations, value);
}

// Each diet permits a subset of the next one's foods.
export function stricterDiet(a: Diet, b: Diet) {
  const level = { jain: 0, veg: 1, eggetarian: 2, nonveg: 3 };
  return level[a] <= level[b] ? a : b;
}

export function toPaise(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const amount = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return null;
  const [rupees, fraction = ""] = amount.split(".");
  const paise = Number(rupees + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : null;
}

export function parsePreferences(data: Record<string, unknown>, evaluation = false): Preferences | null {
  const { city, diet, allergens, budget, deliveryAddress, maxDeliveryMinutes = defaultDeliveryMinutes } = data;
  if (!validDeliveryMinutes(maxDeliveryMinutes)) return null;
  if (!isCity(city) || (diet !== "jain" && diet !== "veg" && diet !== "eggetarian" && diet !== "nonveg")) return null;
  const tags = normalizeAllergens(allergens);
  const budgetPaise = toPaise(budget);
  if (typeof tags === "string" || budgetPaise === null || budgetPaise > 2147483647) return null;
  const address = evaluation ? city + " demo delivery point" :
    typeof deliveryAddress === "string" ? deliveryAddress.trim() : "";
  if (!address || address.length > 300) return null;
  return {
    city, diet, budgetPaise, deliveryAddress: address,
    maxDeliveryMinutes: evaluation ? null : maxDeliveryMinutes,
    allergens: (Object.keys(allergenLabels) as Preferences["allergens"]).filter(tag => tags.has(tag))
  };
}
