import test from "node:test";
import assert from "node:assert/strict";
import { chooseCuisine, cuisines, dishPrice, filterLabels, illustration } from "../src/app/catalogue-view.ts";

function filters() {
  const fields = new FormData();
  for (const [key, value] of Object.entries({
    city: "Mumbai", diet: "veg", cuisine: "", budgetRupees: "300", budgetMode: "under",
    maxMinutes: "30", minSpice: "3", minRating: "4", dishName: "dosa"
  })) fields.set(key, value);
  fields.append("allergens", "peanut");
  fields.append("allergens", "tree_nut");
  return fields;
}

test("switching and toggling cuisines changes only cuisine, including with multiple exclusions", () => {
  const fields = filters();
  const original = [...fields];
  assert.deepEqual(cuisines, ["South Indian", "North Indian", "Biryani", "Chinese",
    "Street Food", "Healthy", "Desserts", "Seafood"]);
  for (const cuisine of cuisines) {
    chooseCuisine(fields, cuisine);
    assert.equal(fields.get("cuisine"), cuisine);
    assert.deepEqual(fields.getAll("allergens"), ["peanut", "tree_nut"]);
  }
  chooseCuisine(fields, "Seafood");
  assert.deepEqual([...fields], original);
});

test("applied chips distinguish strict and inclusive caps and retain stricter profile limits", () => {
  const fields = filters();
  assert.deepEqual(filterLabels(fields), ["dosa", "Vegetarian", "Under ₹300", "30 min max",
    "Spice 3+", "Restaurant 4+", "Exclude peanut tags", "Exclude tree nut tags"]);
  fields.set("budgetMode", "upTo");
  assert.ok(filterLabels(fields).includes("Up to ₹300"));
  const chips = filterLabels(fields, { city: "Mumbai", deliveryAddress: "Demo", diet: "jain",
    budgetPaise: 25050, maxDeliveryMinutes: 30, allergens: ["peanut"] });
  assert.deepEqual(chips.slice(1, 3), ["Jain", "Up to ₹250.5"]);
});

test("cards display rupees and paise without rounding to whole rupees", () => {
  assert.equal(dishPrice.format(29999 / 100), "₹299.99");
  assert.equal(dishPrice.format(30000 / 100), "₹300");
});

test("food photos require a matching dish, with neutral artwork for unmatched dishes", () => {
  assert.equal(illustration("Masala Dosa (Large)", 0), "dosa");
  assert.equal(illustration("Kadai Paneer", 1), "paneer-copper");
  assert.equal(illustration("Chole Bhature", 0), "chole");
  for (const dish of ["Paneer Roll", "Masala Dosa Pizza", "Fish Curry", ""]) {
    assert.equal(illustration(dish, 0), "");
  }
});
