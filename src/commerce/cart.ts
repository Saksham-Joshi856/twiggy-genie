import { foodConflict, normalizeAllergens, type Diet } from "./food.ts";
import { destinations, stricterDiet, toPaise, type Preferences } from "./preferences.ts";
import { nonNegativeInt, quoteCart, type Dish } from "./quote.ts";
import { distanceKm } from "./search.ts";

type Shop = { id: string; name: string; city: string; open: boolean; lat: number; lng: number };
export type CartDish = Dish & { id: string; name: string; restaurant: Shop };
export type CartLimits = {
  maxPaise: number | null;
  maxMinutes: number | null;
  requestedDiet: Diet | null;
  excludedAllergens: Preferences["allergens"];
};

export type Draft = CartLimits & {
  version: number;
  items: { dish: CartDish; quantity: number }[];
};

export type CartAction =
  | { type: "read" | "clear" }
  | { type: "add"; dishId: string; quantity: number; limits: CartLimits }
  | { type: "set"; dishId: string; quantity: number }
  | { type: "remove"; dishId: string };

export function emptyCart(version = 0): Draft {
  return { version, items: [], maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: [] };
}

const intMax = 2147483647;

export function validQuantity(n: unknown): n is number {
  return typeof n === "number" && nonNegativeInt(n) && n > 0 && n <= intMax;
}

// Convert a strict budget to an inclusive paise cap once, before saving it.
export function parseCartLimits(data: Record<string, unknown>): CartLimits | null {
  const { budgetRupees, budgetMode = "under", maxMinutes, diet } = data;
  if (budgetRupees === undefined && data.budgetMode !== undefined) return null;
  if (budgetMode !== "under" && budgetMode !== "upTo") return null;
  let maxPaise = null;
  if (budgetRupees !== undefined) {
    const amount = toPaise(budgetRupees);
    if (amount === null || amount > intMax) return null;
    maxPaise = budgetMode === "under" ? amount - 1 : amount;
    if (maxPaise < 0) return null;
  }
  if (maxMinutes !== undefined &&
      (typeof maxMinutes !== "number" || !nonNegativeInt(maxMinutes) || maxMinutes > intMax)) return null;
  if (diet !== undefined && diet !== "veg" && diet !== "jain" && diet !== "eggetarian" && diet !== "nonveg") return null;
  const tags = normalizeAllergens(data.allergens === undefined ? [] : data.allergens);
  if (typeof tags === "string") return null;
  return {
    maxPaise, maxMinutes: maxMinutes ?? null, requestedDiet: diet ?? null,
    excludedAllergens: [...tags] as Preferences["allergens"]
  };
}

function tighter(a: number | null, b: number | null) {
  return a === null ? b : b === null ? a : Math.min(a, b);
}

function mergeLimits(current: CartLimits, added: CartLimits): CartLimits {
  const { requestedDiet: a } = current;
  const { requestedDiet: b } = added;
  return {
    maxPaise: tighter(current.maxPaise, added.maxPaise),
    maxMinutes: tighter(current.maxMinutes, added.maxMinutes),
    requestedDiet: a && b ? stricterDiet(a, b) : a ?? b,
    excludedAllergens: [...new Set([...current.excludedAllergens, ...added.excludedAllergens])]
  };
}

const reasons = {
  NOT_FOUND: "That dish is unavailable.",
  NOT_IN_CART: "That dish is no longer in your cart.",
  STALE_CART: "Your cart changed. Check the latest items and try again.",
  INVALID_QUANTITY: "Choose a positive whole number of servings.",
  DIET: "This dish conflicts with your diet.",
  ALLERGEN: "This dish contains an allergen you excluded.",
  MISSING_ALLERGEN_DATA: "We cannot verify the allergens for this dish.",
  UNSUPPORTED_ALLERGEN: "We cannot verify the allergen labels.",
  CLOSED: "This restaurant is closed.",
  MIXED_RESTAURANTS: "Choose dishes from one restaurant or clear your cart first.",
  CITY_MISMATCH: "This restaurant is outside your delivery city.",
  OVER_BUDGET: "That would put the cart over your budget.",
  TOO_SLOW: "The estimated delivery time exceeds your limit.",
  INVALID_INPUT: "We cannot verify this cart.",
  INVALID_LINE: "We cannot verify the quantity or price.",
  INVALID_TOTAL: "We cannot verify the total.",
  EMPTY_CART: "Your cart is empty."
};

function issue(code: keyof typeof reasons, dishId?: string) {
  return { code, reason: reasons[code], ...(dishId && { dishId }) };
}

export function cartView(profile: Preferences, draft: Draft) {
  const shop = draft.items[0]?.dish.restaurant;
  const items = draft.items.map(({ dish, quantity }) => ({
    dishId: dish.id, name: dish.name, kind: dish.kind, unitPaise: dish.pricePaise,
    quantity, linePaise: dish.pricePaise * quantity
  }));
  const budgetPaise = Math.min(profile.budgetPaise, draft.maxPaise ?? profile.budgetPaise);
  const maxMinutes = tighter(profile.maxDeliveryMinutes, draft.maxMinutes);
  const diet = draft.requestedDiet ? stricterDiet(profile.diet, draft.requestedDiet) : profile.diet;
  const allergens = [...new Set([...profile.allergens, ...draft.excludedAllergens])];
  const effective = { ...profile, diet, allergens, budgetPaise };
  // Pass a request deadline separately because evaluation users can have no profile limit.
  const quote = shop && quoteCart(effective,
    { ...shop, distanceKm: distanceKm(shop, destinations[profile.city]) }, draft.items,
    { maxMinutes: draft.maxMinutes ?? undefined });
  let problem = null;
  if (shop && shop.city !== profile.city) {
    problem = issue("CITY_MISMATCH", items[0].dishId);
  } else if (quote?.error) {
    const offending = draft.items.find(({ dish }) =>
      dish.restaurantId !== shop.id || foodConflict(effective, dish) === quote.error);
    problem = issue(quote.error, offending?.dish.id);
  }
  const totalPaise = items.reduce((sum, item) => sum + item.linePaise, 0);
  return {
    version: draft.version, restaurant: shop ? { id: shop.id, name: shop.name } : null,
    items, itemCount: items.reduce((count, item) => count + item.quantity, 0),
    budgetPaise, maxMinutes, diet, allergens, totalPaise, remainingPaise: budgetPaise - totalPaise,
    confirmationsNeeded: problem ? null : quote?.confirmationsNeeded ?? null,
    etaMinutes: problem ? null : quote?.etaMinutes ?? null, problem
  };
}

export type CartView = ReturnType<typeof cartView>;
export type CartResult = { cart: CartView; error?: ReturnType<typeof issue>; next?: Draft };
export type CartService = (userId: string, action: CartAction, version?: number) => Promise<CartResult>;

// A rejected edit returns the current snapshot and no write instruction.
export function planCart(profile: Preferences, current: Draft, action: CartAction,
  candidate?: CartDish, expectedVersion?: number): CartResult {
  const cart = cartView(profile, current);
  if (action.type === "read") return { cart };
  if (expectedVersion !== undefined && expectedVersion !== current.version) {
    return { cart, error: issue("STALE_CART") };
  }
  const version = current.version + 1;
  let next = emptyCart(version);
  if ("dishId" in action) {
    const id = action.dishId;
    const line = current.items.find(item => item.dish.id === id);
    if (action.type !== "add" && !line) return { cart, error: issue("NOT_IN_CART", id) };
    const items = current.items.filter(item => item.dish.id !== id);
    if (action.type !== "remove") {
      const dish = line?.dish ?? candidate;
      if (!dish || dish.id !== id) return { cart, error: issue("NOT_FOUND", id) };
      if (cart.restaurant && dish.restaurantId !== cart.restaurant.id) {
        return { cart, error: issue("MIXED_RESTAURANTS", id) };
      }
      const quantity = action.quantity + (action.type === "add" ? line?.quantity ?? 0 : 0);
      if (!validQuantity(action.quantity) || !validQuantity(quantity)) {
        return { cart, error: issue("INVALID_QUANTITY", id) };
      }
      items.push({ dish, quantity });
      items.sort((a, b) => a.dish.id.localeCompare(b.dish.id));
    }
    if (items.length) {
      const limits = action.type === "add" ? mergeLimits(current, action.limits) : current;
      next = { ...limits, version, items };
    }
  }
  const proposed = cartView(profile, next);
  if (proposed.problem) {
    const error = proposed.problem;
    return { cart, error: "dishId" in action && !error.dishId ? issue(error.code, action.dishId) : error };
  }
  return { cart: proposed, next };
}
