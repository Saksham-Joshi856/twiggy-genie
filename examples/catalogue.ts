import { loadCatalogue } from "../src/commerce/catalogue.ts";
import { findDishes } from "../src/commerce/search.ts";

const data = loadCatalogue();
// Sample request 1, translated to explicit filters by hand. No LLM is involved.
const results = findDishes(data, { diet: "veg", allergens: ["peanut"], budgetPaise: 50_000 }, {
  city: "Bengaluru", destination: { lat: 12.9716, lng: 77.5946 },
  minSpice: 4, maxPaise: 29_999, maxMinutes: 30
});
console.log("Bengaluru demo with example coordinates. Vegetarian, no peanuts, spice 4+, under ₹300, within 30 minutes.");
console.log(results.length, "matching dishes. Showing up to five, sorted by ETA then price.");
for (const row of results.slice(0, 5)) {
  console.log(row.dishId, row.dish, "at", row.restaurantId, row.restaurant,
    "₹" + row.totalPaise / 100, row.etaMinutes + " min", "spice " + row.spiceLevel);
}
