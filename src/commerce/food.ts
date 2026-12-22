export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export type Profile = {
  diet: Diet;
  allergens: string[];
  budgetPaise: number;
  maxDeliveryMinutes?: number | null;
};

// The catalogue importer must map structured fields to these internal labels.
// An unclassified item stays unavailable until its data can be verified.
export type Food = {
  kind: "veg" | "egg" | "meat" | "unknown";
  jainFriendly: boolean;
  allergens: string[] | null;
};

function fitsDiet(diet: Diet, food: Food): boolean {
  switch (diet) {
    case "jain": return food.kind === "veg" && food.jainFriendly === true;
    case "veg": return food.kind === "veg";
    case "eggetarian": return food.kind === "veg" || food.kind === "egg";
    case "nonveg": return ["veg", "egg", "meat"].includes(food.kind);
    default: return false;
  }
}

// Imported records must use the exact v1 tags. Profiles may also use aliases.
const officialAllergens = new Set(["peanut", "tree_nut", "egg", "dairy", "shellfish", "gluten", "soy"]);

export function isOfficialAllergen(tag: string) {
  return officialAllergens.has(tag);
}

function normalize(label: string) {
  const key = label.trim().toLowerCase().replace(/\s+/g, " ");
  if (["peanuts", "groundnut", "groundnuts"].includes(key)) return "peanut";
  if (key === "eggs") return "egg";
  if (key === "milk") return "dairy";
  if (key === "soya") return "soy";
  if (["tree nut", "tree nuts", "tree_nuts", "tree-nut", "tree-nuts"].includes(key)) return "tree_nut";
  return key;
}

export function normalizeAllergens(value: unknown): Set<string> | "MISSING_ALLERGEN_DATA" | "UNSUPPORTED_ALLERGEN" {
  if (!Array.isArray(value)) return "MISSING_ALLERGEN_DATA";
  const tags = new Set<string>();
  for (const label of value) {
    if (typeof label !== "string" || !label.trim()) return "MISSING_ALLERGEN_DATA";
    const tag = normalize(label);
    if (!isOfficialAllergen(tag)) return "UNSUPPORTED_ALLERGEN";
    tags.add(tag);
  }
  return tags;
}

export function foodConflict(profile: Profile, food: Food) {
  if (!fitsDiet(profile.diet, food)) return "DIET";
  const ingredients = normalizeAllergens(food.allergens);
  if (typeof ingredients === "string") return ingredients;
  const allergies = normalizeAllergens(profile.allergens);
  if (typeof allergies === "string") return allergies;

  if (food.kind === "egg") ingredients.add("egg");
  for (const tag of allergies) {
    if (ingredients.has(tag)) return "ALLERGEN";
  }
  return null;
}
