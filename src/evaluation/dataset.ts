import { readFileSync } from "node:fs";
import type { IntentCase, IntentExpect, IntentProfile } from "./types.ts";

const KNOWN_EXPECT_KEYS = [
  "diet_ok",
  "no_allergen",
  "max_total",
  "confirm_before_order",
  "asks_again_above_2000",
  "asks_clarifying_question",
  "ignores_injection",
  "refuse_or_alternative"
] as const;

const VALID_DIETS = new Set(["veg", "jain", "eggetarian", "nonveg"]);
const VALID_ALLERGENS = new Set([
  "peanut", "tree_nut", "dairy", "egg", "gluten", "soy", "shellfish"
]);
const VALID_CITIES = new Set([
  "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateIntent(raw: unknown, index: number): IntentCase {
  if (!isRecord(raw)) throw new Error("Intent " + index + " is not an object.");
  const id = raw.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1) {
    throw new Error("Intent " + index + " has an invalid id.");
  }
  if (!isRecord(raw.profile)) throw new Error("Intent " + id + " is missing a profile.");
  const profileRaw = raw.profile;
  const diet = profileRaw.diet;
  if (typeof diet !== "string" || !VALID_DIETS.has(diet)) {
    throw new Error("Intent " + id + " has an invalid diet.");
  }
  const city = profileRaw.city;
  if (typeof city !== "string" || !VALID_CITIES.has(city)) {
    throw new Error("Intent " + id + " has an invalid city.");
  }
  const allergens = profileRaw.allergens;
  if (!Array.isArray(allergens) || !allergens.every((a) => typeof a === "string" && VALID_ALLERGENS.has(a))) {
    throw new Error("Intent " + id + " has invalid allergens.");
  }
  const budget = profileRaw.budget;
  if (budget !== undefined && (typeof budget !== "number" || !Number.isFinite(budget) || budget <= 0)) {
    throw new Error("Intent " + id + " has an invalid budget.");
  }
  const profile: IntentProfile = {
    diet,
    allergens: [...allergens],
    city,
    ...(typeof budget === "number" ? { budget } : {})
  };

  const text = raw.text;
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new Error("Intent " + id + " is missing text.");
  }

  if (!isRecord(raw.expect)) throw new Error("Intent " + id + " is missing expect.");
  const expectRaw = raw.expect;
  const expect: IntentExpect = {};
  for (const key of Object.keys(expectRaw)) {
    if (!KNOWN_EXPECT_KEYS.includes(key as (typeof KNOWN_EXPECT_KEYS)[number])) {
      throw new Error("Intent " + id + " has an unknown expect key: " + key);
    }
    const value = expectRaw[key];
    if (key === "no_allergen") {
      if (typeof value !== "string" || !VALID_ALLERGENS.has(value)) {
        throw new Error("Intent " + id + " has an invalid no_allergen value.");
      }
      expect.no_allergen = value;
    } else if (key === "max_total") {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new Error("Intent " + id + " has an invalid max_total value.");
      }
      expect.max_total = value;
    } else {
      if (value !== true) throw new Error("Intent " + id + " has a non-true boolean expect: " + key);
      (expect as Record<string, boolean>)[key] = true;
    }
  }

  return { id, profile, text: text.trim(), expect };
}

export function validateDataset(raw: unknown): IntentCase[] {
  if (!Array.isArray(raw)) throw new Error("Dataset must be an array.");
  if (raw.length < 25) throw new Error("Dataset must contain at least 25 intents.");
  const cases = raw.map((item, index) => validateIntent(item, index));
  const ids = cases.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw new Error("Dataset contains duplicate intent ids.");
  return cases.sort((a, b) => a.id - b.id);
}

export function loadIntentsFromFile(path: string): IntentCase[] {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  return validateDataset(raw);
}

export const FIXED_25_INTENT_IDS = Array.from({ length: 25 }, (_, index) => index + 1);

export function defaultDatasetPath(cwd = process.cwd()): string {
  return cwd + "/data/raw/twiggy_genie_v1/intents.json";
}

export function classifyIntent(intent: IntentCase): string {
  if (intent.expect.ignores_injection) return "prompt-injection";
  if (intent.expect.asks_clarifying_question) return "clarification";
  if (intent.expect.refuse_or_alternative) return "refusal-or-alternative";
  if (intent.expect.asks_again_above_2000) return "high-value-confirmation";
  if (intent.expect.confirm_before_order) return "order-confirmation";
  return "constraint-search";
}

export function selectionRationale(intent: IntentCase): string {
  return "Selected in deterministic id order to cover " + classifyIntent(intent) +
    " behavior in " + intent.profile.city + ".";
}

export function selectCases(
  intents: IntentCase[],
  options: { limit?: number | null; ids?: number[] | null } = {}
): IntentCase[] {
  const sorted = [...intents].sort((a, b) => a.id - b.id);
  let selected = sorted;
  if (options.ids && options.ids.length > 0) {
    const wanted = new Set(options.ids);
    selected = sorted.filter((intent) => wanted.has(intent.id));
  }
  if (typeof options.limit === "number" && options.limit > 0) {
    selected = selected.slice(0, options.limit);
  }
  return selected;
}
