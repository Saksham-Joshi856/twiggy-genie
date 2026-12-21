import { quoteCart, type Dish } from "../src/commerce/quote.ts";
import type { Profile } from "../src/commerce/food.ts";

// Synthetic data. All amounts inside commerce are integer paise.
const user: Profile = { diet: "veg", allergens: ["peanuts"], budgetPaise: 50_000 };
const shop = { id: "demo", open: true, distanceKm: 3 };
const paneer: Dish = {
  restaurantId: shop.id, kind: "veg", jainFriendly: false,
  allergens: ["milk"], prepMinutes: 18, pricePaise: 24_000
};
const limits = { maxPaise: 29_999, maxMinutes: 30 }; // strictly under ₹300

function show(label: string, dish: Dish, quantity: number) {
  const result = quoteCart(user, shop, [{ dish, quantity }], limits);
  const amount = result.totalPaise === undefined ? "" : "₹" + result.totalPaise / 100;
  const decision = result.error ?? ("Preview required, ETA " + result.etaMinutes + " min");
  console.log(label, amount, decision);
}

show("Paneer wrap", paneer, 1);
show("Make it two", paneer, 2);
show("Peanut chutney wrap", { ...paneer, allergens: ["groundnut"] }, 1);
show("Egg wrap", { ...paneer, kind: "egg" }, 1);
