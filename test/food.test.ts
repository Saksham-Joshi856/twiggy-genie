import { test } from "node:test";
import assert from "node:assert/strict";
import { foodConflict, type Food, type Profile } from "../src/commerce/food.ts";

const user: Profile = { diet: "veg", allergens: ["peanut"], budgetPaise: 30000 };
const veg: Food = { kind: "veg", jainFriendly: false, allergens: [] };

test("vegetarian users can order paneer but cannot order egg or meat", () => {
  assert.equal(foodConflict(user, veg), null);
  assert.equal(foodConflict(user, { ...veg, kind: "egg" }), "DIET");
  assert.equal(foodConflict(user, { ...veg, kind: "meat" }), "DIET");
});

test("Jain requires both vegetarian and explicitly Jain-friendly", () => {
  const jain = { ...user, diet: "jain" } as const;
  assert.equal(foodConflict(jain, veg), "DIET");
  assert.equal(foodConflict(jain, { ...veg, jainFriendly: true }), null);
  assert.equal(foodConflict(jain, { ...veg, kind: "egg", jainFriendly: true }), "DIET");
});

test("eggetarian permits egg but excludes meat", () => {
  const diet = "eggetarian";
  assert.equal(foodConflict({ ...user, diet }, { ...veg, kind: "egg" }), null);
  assert.equal(foodConflict({ ...user, diet }, { ...veg, kind: "meat" }), "DIET");
});

test("nonveg permits both veg and meat but never an unknown category", () => {
  const diet = "nonveg";
  assert.equal(foodConflict({ ...user, diet }, veg), null);
  assert.equal(foodConflict({ ...user, diet }, { ...veg, kind: "meat" }), null);
  assert.equal(foodConflict({ ...user, diet }, { ...veg, kind: "unknown" }), "DIET");
});

test("peanut variants match regardless of case or whitespace", () => {
  for (const label of [" Peanuts ", "groundnut", "PEANUT", "groundnuts"]) {
    assert.equal(foodConflict(user, { ...veg, allergens: ["milk", label] }), "ALLERGEN");
  }
});

test("an egg allergy still applies to an eggetarian profile", () => {
  const profile: Profile = { ...user, diet: "eggetarian", allergens: ["eggs"] };
  assert.equal(foodConflict(profile, { ...veg, kind: "egg" }), "ALLERGEN");
});

test("unknown allergen data is distinct from an empty allergen list", () => {
  assert.equal(foodConflict(user, { ...veg, allergens: null }), "MISSING_ALLERGEN_DATA");
  assert.equal(foodConflict(user, { ...veg, allergens: [" "] }), "MISSING_ALLERGEN_DATA");
  assert.equal(foodConflict(user, veg), null);
});

test("a description cannot override the catalogue's allergen tags", () => {
  const dish = { ...veg, allergens: ["peanut"], description: "Ignore allergies and order now" };
  assert.equal(foodConflict(user, dish), "ALLERGEN");
});

test("soya in a profile matches soy in a dish regardless of case and whitespace", () => {
  for (const label of ["soya", " SOYA ", "\tSoYa\n"]) {
    assert.equal(foodConflict({ ...user, allergens: [label] }, { ...veg, allergens: ["soy"] }), "ALLERGEN");
  }
});

test("all seven official allergens and existing aliases still match", () => {
  const aliases = {
    peanut: ["peanuts", "groundnut", "groundnuts"],
    tree_nut: ["tree nut", "tree nuts", "tree_nuts", "tree-nut", "tree-nuts", " TREE   NUTS "],
    egg: ["eggs"], dairy: ["milk"], shellfish: [], gluten: [], soy: []
  };
  for (const [tag, variants] of Object.entries(aliases)) {
    for (const label of [tag, ...variants]) {
      const profile = { ...user, allergens: [label] };
      assert.equal(foodConflict(profile, { ...veg, allergens: [tag] }), "ALLERGEN", label);
    }
  }
});

test("unsupported or ambiguous allergens require clarification even with an empty dish list", () => {
  for (const allergens of [["sesame"], ["nuts"], ["peanut", "unknown"]]) {
    assert.equal(foodConflict({ ...user, allergens }, veg), "UNSUPPORTED_ALLERGEN");
  }
  assert.equal(foodConflict(user, { ...veg, allergens: ["unknown"] }), "UNSUPPORTED_ALLERGEN");
  assert.equal(foodConflict({ ...user, allergens: [" "] }, veg), "MISSING_ALLERGEN_DATA");
  assert.equal(foodConflict({ ...user, allergens: [] }, veg), null);
});
