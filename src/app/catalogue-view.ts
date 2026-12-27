import { allergenLabels, dietLabels, stricterDiet, toPaise, type Preferences } from "../commerce/preferences.ts";

export const cuisines = [
  "South Indian", "North Indian", "Biryani", "Chinese",
  "Street Food", "Healthy", "Desserts", "Seafood"
] as const;

export function chooseCuisine(fields: FormData, cuisine: typeof cuisines[number] | "") {
  fields.set("cuisine", fields.get("cuisine") === cuisine ? "" : cuisine);
}

// Report applied limits from the submitted snapshot, including stricter saved limits.
export function filterLabels(fields: FormData, profile?: Preferences) {
  const diet = fields.get("diet") as Preferences["diet"];
  const cap = toPaise(String(fields.get("budgetRupees")));
  const under = fields.get("budgetMode") === "under";
  const saved = profile && cap !== null && profile.budgetPaise < cap;
  const allergens = fields.getAll("allergens").map(tag => allergenLabels[tag as keyof typeof allergenLabels]);
  return [
    fields.get("cuisine"), fields.get("dishName"),
    dietLabels[profile ? stricterDiet(diet, profile.diet) : diet],
    saved ? "Up to ₹" + profile.budgetPaise / 100 : (under ? "Under ₹" : "Up to ₹") + fields.get("budgetRupees"),
    fields.get("maxMinutes") + " min max",
    Number(fields.get("minSpice")) ? "Spice " + fields.get("minSpice") + "+" : "",
    Number(fields.get("minRating")) ? "Restaurant " + fields.get("minRating") + "+" : "",
    ...allergens.map(name => "Exclude " + name.toLowerCase() + " tags")
  ].filter(Boolean).map(String);
}

export function illustration(dish: string, variant: number) {
  const name = dish.replace(/\s*\([^()]*\)$/, "").trim().toLowerCase();
  if (name === "masala dosa" || name === "mysore masala dosa") return "dosa";
  if (name === "kadai paneer") return variant % 2 ? "paneer-copper" : "paneer";
  if (name === "chole bhature") return "chole";
  return "";
}

export const dishPrice = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2
});
