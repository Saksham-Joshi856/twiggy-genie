export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export type Profile = {
  diet: Diet;
  allergens: string[];
  budgetPaise: number;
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

function normalize(label: string) {
  const key = label.trim().toLowerCase();
  if (["peanuts", "groundnut", "groundnuts"].includes(key)) return "peanut";
  if (key === "eggs") return "egg";
  if (key === "milk") return "dairy";
  if (["tree nut", "tree nuts", "tree_nuts", "tree-nut", "tree-nuts"].includes(key)) return "tree_nut";
  return key;
}

function validLabels(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every(label => typeof label === "string" && label.trim().length > 0);
}

export function foodConflict(profile: Profile, food: Food) {
  if (!fitsDiet(profile.diet, food)) return "DIET";
  if (!validLabels(food.allergens) || !validLabels(profile.allergens)) {
    return "MISSING_ALLERGEN_DATA";
  }

  const ingredients = new Set(food.allergens.map(normalize));
  if (food.kind === "egg") ingredients.add("egg");
  if (profile.allergens.some(label => ingredients.has(normalize(label)))) {
    return "ALLERGEN";
  }
  return null;
}
