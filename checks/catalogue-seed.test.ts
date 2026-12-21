import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalogue } from "../src/commerce/catalogue.ts";
import { checkImport, verifyCatalogue } from "../scripts/catalogue-checks.ts";

const source = loadCatalogue();
const restaurants = [...source.restaurants.values()];
const dishes = [...source.dishes.values()];

test("v1 matches expected totals regardless of database row order", () => {
  const stats = verifyCatalogue(source, restaurants.toReversed(), dishes.toReversed());
  assert.equal(stats.zeroSpice, 430);
  assert.equal(stats.invalidAllergens, 0);
});

test("reject a partial catalogue or unbalanced menus before seeding", () => {
  const partial = structuredClone(source);
  partial.dishes.delete("D0001");
  assert.throws(() => checkImport(partial), /Incomplete dish/);

  const unbalanced = structuredClone(source);
  unbalanced.dishes.get("D0001")!.restaurantId = "R002";
  assert.throws(() => checkImport(unbalanced), /25 dishes/);
});

test("reject JavaScript integers too large for PostgreSQL before seeding", () => {
  for (const field of ["pricePaise", "prepMinutes"] as const) {
    const copy = structuredClone(source);
    copy.dishes.get("D0001")![field] = 2_147_483_648;
    assert.throws(() => checkImport(copy), /PostgreSQL Int/);
  }
});

test("duplicate IDs cannot conceal a missing row", () => {
  const duplicate = dishes.with(1, dishes[0]);
  assert.throws(() => verifyCatalogue(source, restaurants, duplicate), /Duplicate ID/);
});

test("equal totals cannot conceal changed fields or relationships", () => {
  const changed = restaurants.with(0, { ...restaurants[0], lat: restaurants[0].lat + 0.01 });
  assert.throws(() => verifyCatalogue(source, changed, dishes), /differs/);

  const first = dishes[0];
  for (const edit of [
    { pricePaise: first.pricePaise * 100 },
    { allergens: [...(first.allergens ?? []), "soy"] },
    { restaurantId: "R002" },
    { kind: first.kind === "veg" ? "egg" : "veg" } as const,
  ]) {
    const rows = dishes.with(0, { ...first, ...edit });
    assert.throws(() => verifyCatalogue(source, restaurants, rows), /differs/);
  }
});
