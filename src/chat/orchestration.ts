import type { z } from "zod";
import type { ApprovalStage } from "../commerce/approvals.ts";
import { stricterDiet, toPaise, type City } from "../commerce/preferences.ts";
import { normalizeAllergens } from "../commerce/food.ts";
import type {
  cartOutputSchema,
  getMenuOutputSchema,
  previewOrderOutputSchema,
  searchRestaurantsOutputSchema,
  trackedOrderOutputSchema
} from "../mcp/tools.ts";
import {
  validateIntentUpdate,
  type AllergenTag,
  type LastSearchDish,
  type OrderingIntent,
  type SavedProfileSnapshot
} from "./conversations.ts";
import { redactSensitiveText } from "./events.ts";

export type CartOutput = z.infer<typeof cartOutputSchema>;
export type PreviewOrderOutput = z.infer<typeof previewOrderOutputSchema>;
export type TrackedOrderOutput = z.infer<typeof trackedOrderOutputSchema>;
export type SearchOutput = z.infer<typeof searchRestaurantsOutputSchema>;
export type MenuOutput = z.infer<typeof getMenuOutputSchema>;

export type SafeCart = {
  version: number;
  empty: boolean;
  restaurant: { restaurantId: string; name: string } | null;
  items: { dishId: string; name: string; quantity: number; unitRupees: string; lineRupees: string }[];
  itemCount: number;
  totalRupees: string;
  budgetRupees: string;
  remainingRupees: string;
  etaMinutes: number | null;
  confirmationsNeeded: 1 | 2 | null;
  diet: string;
  excludedAllergens: string[];
  problem: { code: string; reason: string; dishId?: string } | null;
};

export type SafePreview = {
  readyForApproval: boolean;
  problem: { code: string; reason: string } | null;
  cartVersion: number;
  restaurant: { restaurantId: string; name: string };
  items: { dishId: string; name: string; quantity: number; unitRupees: string; lineRupees: string }[];
  totalRupees: string;
  etaMinutes: number;
  confirmationsNeeded: 1 | 2;
  expiresAt: string;
  approvalReference: string | null;
  approvalStage: ApprovalStage | null;
};

export type SafeRecommendation = {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: string;
  rating: number;
  priceRupees: string;
  totalRupees: string | null;
  quantity: number;
  kind: "veg" | "egg" | "meat";
  jainFriendly: boolean;
  spiceLevel: number;
  etaMinutes: number;
  declaredAllergens: string[];
};

/** Bounded display data taken from validated search tools; never instructions or secrets. */
export function safeSearchRecommendations(search: SearchOutput): SafeRecommendation[] {
  const out: SafeRecommendation[] = [];
  for (const shop of search.restaurants) {
    for (const dish of shop.dishes) {
      if (out.length >= 10) return out;
      out.push({
        dishId: dish.dishId,
        name: dish.name,
        restaurantId: shop.restaurantId,
        restaurantName: shop.name,
        city: shop.city,
        cuisine: shop.cuisine,
        rating: shop.rating,
        priceRupees: dish.priceRupees,
        totalRupees: dish.totalRupees,
        quantity: search.quantity,
        kind: dish.kind,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        etaMinutes: dish.etaMinutes,
        declaredAllergens: [...dish.declaredAllergens]
      });
    }
  }
  return out;
}

export function safeMenuRecommendations(menu: MenuOutput): SafeRecommendation[] {
  return menu.dishes.slice(0, 10).map((dish) => ({
    dishId: dish.dishId,
    name: dish.name,
    restaurantId: menu.restaurantId,
    restaurantName: menu.name,
    city: menu.city,
    cuisine: menu.cuisine,
    rating: menu.rating,
    priceRupees: dish.priceRupees,
    totalRupees: null,
    quantity: 1,
    kind: dish.kind,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    etaMinutes: dish.etaMinutes,
    declaredAllergens: [...dish.declaredAllergens]
  }));
}

export type SafeOrder = {
  orderId: string;
  status: string;
  estimatedDeliveryAt: string | null;
  timeline: { status: string; at: string | null }[];
  restaurant: { restaurantId: string; name: string };
  items: { dishId: string; name: string; quantity: number; unitRupees: string; lineRupees: string }[];
  totalRupees: string;
  etaMinutes: number;
  placedAt: string;
  canCancel: boolean;
};

const numberWords: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10
};

const ordinalIndexes: Record<string, number> = {
  first: 0, "1st": 0, second: 1, "2nd": 1, third: 2, "3rd": 2,
  fourth: 3, "4th": 3, fifth: 4, "5th": 4, last: -1
};

function numberFromToken(token: string): number | null {
  const lower = token.toLowerCase();
  if (Object.hasOwn(numberWords, lower)) return numberWords[lower];
  if (/^\d{1,4}$/.test(token)) return Number(token);
  return null;
}

export type ExplicitQuantity =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "value"; quantity: number };

export function parseExplicitQuantity(message: string): ExplicitQuantity {
  const patterns = [
    /\b(?:add|put|include|order|buy|purchase)\s+(?:me\s+)?(?:qty\s*)?(\d{1,4}|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\b/i,
    /\b(?:quantity|qty)\s*(?:of|:|=)?\s*(\d{1,4})\b/i,
    /\b(\d{1,3})\s*(?:x|×)\b/i
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (!match) continue;
    const value = numberFromToken(match[1]);
    if (value === null) return { kind: "invalid" };
    if (!Number.isInteger(value) || value < 1 || value > 100) return { kind: "invalid" };
    return { kind: "value", quantity: value };
  }
  return { kind: "none" };
}

export function parseQuantityEdit(message: string): ExplicitQuantity {
  const patterns = [
    /\b(?:make|set|change|update|switch|adjust)\s+(?:it|that|this|them|the\s+quantity|quantity|qty|the\s+order|my\s+order)\s+(?:(?:to|for)\s+)?(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:people|persons|guests|adults)\b)/i
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (!match) continue;
    const value = numberFromToken(match[1]);
    if (value === null) return { kind: "invalid" };
    if (!Number.isInteger(value) || value < 1 || value > 100) return { kind: "invalid" };
    return { kind: "value", quantity: value };
  }
  return { kind: "none" };
}

export function hasExplicitCartMutationRequest(message: string): boolean {
  const lower = message.toLowerCase();
  // Quoted text is not an authorization to mutate the cart.
  const unquoted = lower.replace(/"[^"]*"|'[^']*'/g, " ");
  // Negated requests are never authorization.
  if (/\b(?:do\s+not|don't|cannot|can't|won't|will\s+not|not|never|no|without|avoid|excluding)\b[^.!?]{0,40}\b(?:add|put|include|order|buy|purchase|make|set|change|update)\b/.test(unquoted)) {
    return false;
  }
  // Hypothetical or informational requests are not authorization.
  if (/\b(?:if|unless|suppose|assuming|maybe|perhaps|what\s+if)\b/.test(unquoted)) return false;
  if (/\b(?:how|status|track|history)\b/.test(unquoted) && !/\b(?:please|can you|could you|would you|will you)\b/.test(unquoted)) {
    return false;
  }
  const quantityEdit = parseQuantityEdit(message);
  if (quantityEdit.kind !== "none") {
    if (/\b(?:should|shall|can|could|may|might)\s+i\b/.test(unquoted)) return false;
    return true;
  }
  const verb = /\b(?:add|put|include|order|buy|purchase)\b/.test(unquoted);
  if (!verb) return false;
  const politeRequest = /\b(?:please|can you|could you|would you|will you)\s+(?:add|put|include|order|buy|purchase)\b/.test(unquoted);
  const recommendationQuestion = /\b(?:recommend|suggest|which|what should|should i)\b/.test(unquoted);
  if (recommendationQuestion && !politeRequest && !/^(?:add|put|include|order|buy|purchase)\b/.test(unquoted.trim())) return false;
  const cartWord = /\b(?:cart|basket|bag)\b/.test(unquoted);
  const quantity = parseExplicitQuantity(message).kind !== "none";
  const ordinal = /\b(?:first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)\b/.test(unquoted);
  return cartWord || quantity || ordinal;
}

export function hasExplicitPreviewRequest(message: string): boolean {
  return /\b(?:preview(?:\s+(?:my\s+|the\s+)?order)?|order\s+preview|review\s+(?:my\s+|the\s+)?order|checkout|check\s+out|ready\s+to\s+(?:order|checkout)|show\s+(?:me\s+)?(?:the\s+)?order\s+(?:preview|summary))\b/i.test(message);
}

export function extractOrderIdReference(message: string): string | null {
  const match = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.exec(message);
  return match ? match[0] : null;
}

function extractAllergens(message: string): AllergenTag[] {
  const patterns: [AllergenTag, RegExp][] = [
    ["peanut", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?(?:peanuts?|groundnuts?)\b|\bpeanut[- ]?(?:free|exclusion|allergy)\b/i],
    ["tree_nut", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?tree[- ]?nuts?\b|\btree[- ]?nut[- ]?(?:free|allergy)\b/i],
    ["egg", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?eggs?\b|\begg[- ]?(?:free|allergy)\b/i],
    ["dairy", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?(?:dairy|milk)\b|\bdairy[- ]?(?:free|allergy)\b/i],
    ["shellfish", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?(?:shellfish|prawns?|shrimp)\b/i],
    ["gluten", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?(?:gluten|wheat)\b|\bgluten[- ]?(?:free|allergy)\b/i],
    ["soy", /\b(?:without|no|exclude|avoid|allergic to|allergy to)\s+(?:any\s+)?(?:soy|soya)\b|\bsoy[- ]?(?:free|allergy)\b/i]
  ];
  return patterns.filter(([, pattern]) => pattern.test(message)).map(([tag]) => tag);
}

/**
 * Deterministic extraction of safe, explicit constraints from the current user
 * message. Saving the result goes through the Phase 4.3 validator, so saved
 * diet, allergen, budget and delivery restrictions can never be weakened.
 */
export function extractMessageIntent(message: string, saved: SavedProfileSnapshot): OrderingIntent | null {
  const update: Record<string, unknown> = {};
  const under = /\b(?:under|below|less than)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)(?!\d)(?!\s*(?:min|mins|minute|minutes)\b)/i.exec(message);
  const upTo = /\b(?:up\s*to|upto|at most|max(?:imum)?(?:\s+budget)?|budget(?:\s+of)?|within\s+budget(?:\s+of)?)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)(?!\d)(?!\s*(?:min|mins|minute|minutes)\b)/i.exec(message);
  if (under) {
    update.budgetRupees = under[1];
    update.budgetMode = "under";
  } else if (upTo) {
    update.budgetRupees = upTo[1];
    update.budgetMode = "upTo";
  }
  if (update.budgetRupees !== undefined) {
    const paise = toPaise(update.budgetRupees);
    delete update.budgetRupees;
    if (paise !== null && paise >= 0 && paise <= 2_147_483_647) {
      update.budgetPaise = paise;
    } else {
      delete update.budgetMode;
    }
  }

  const eta = /\b(?:within|in|under|by|max(?:imum)?)\s*(\d+)\s*(?:min|mins|minute|minutes)\b/i.exec(message);
  if (eta) update.maxDeliveryMinutes = Number(eta[1]);

  if (/\bjain\b/i.test(message)) update.diet = "jain";
  else if (/\bnon[- ]?veg(?:etarian)?\b/i.test(message)) update.diet = "nonveg";
  else if (/\beggetarian\b/i.test(message)) update.diet = "eggetarian";
  else if (/\b(?:vegetarian|veg)\b/i.test(message)) update.diet = "veg";

  const allergens = extractAllergens(message);
  if (allergens.length > 0) update.excludedAllergens = allergens;

  // Deterministic spice interpretation. Explicit numbers take precedence over
  // qualitative words; the value is clamped to the supported 0-5 range.
  const spiceNumber =
    /\bspice(?:\s*(?:level|rating))?\s*(?:of|:|=)?\s*(\d)(?:\s*\/\s*5)?\b/i.exec(message) ??
    /\b(?:level|rating)\s*(?:of|:|=)?\s*(\d)\s*(?:\/\s*5)?\s*spice\b/i.exec(message) ??
    /\bspic(?:y|iness)\s*(\d)\b/i.exec(message) ??
    /\bheat\s*(?:level)?\s*(?:of|:|=)?\s*(\d)\b/i.exec(message);
  if (spiceNumber) {
    const value = Number(spiceNumber[1]);
    if (Number.isInteger(value) && value >= 0 && value <= 5) update.minSpice = value;
  } else if (/extremely\s+spicy/i.test(message)) {
    update.minSpice = 5;
  } else if (/very\s+spicy/i.test(message)) {
    update.minSpice = 4;
  } else if (/medium\s+spicy/i.test(message)) {
    update.minSpice = 2;
  } else if (/mildly\s+spicy|mild\s+spicy/i.test(message)) {
    update.minSpice = 1;
  } else if (/\bspicy\b/i.test(message)) {
    update.minSpice = 3;
  }

  if (Object.keys(update).length === 0) return null;
  const validation = validateIntentUpdate(update, saved);
  return validation.ok ? validation.intent : null;
}

const allowedArgs: Record<string, readonly string[]> = {
  search_restaurants: [
    "city", "cuisine", "dishName", "minRating", "minSpice", "maxMinutes", "quantity",
    "vegOnly", "diet", "allergens", "budgetRupees", "budgetMode", "limit", "offset", "dishesPerRestaurant"
  ],
  get_menu: ["restaurantId", "limit", "offset"],
  add_to_cart: ["dishId", "quantity", "budgetRupees", "budgetMode", "maxMinutes", "diet", "allergens"],
  view_cart: [],
  preview_order: ["cartVersion"],
  track_order: ["orderId"]
};

const placeholderStrings = new Set(["none", "null", "undefined"]);
const optionalSearchTextArgs = new Set(["city", "cuisine", "dishName"]);

/** Drops any parameter the real MCP schema does not support. */
export function sanitizeForwardArgs(toolName: string, args: Record<string, unknown>): Record<string, unknown> {
  const allowed = allowedArgs[toolName];
  if (!allowed) return {};
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue;
    const value = args[key];
    if (toolName === "search_restaurants" && optionalSearchTextArgs.has(key) && typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length === 0 || placeholderStrings.has(trimmed.toLowerCase())) continue;
    }
    out[key] = value;
  }
  return out;
}

export function applyIntentToArgs(
  toolName: string,
  inputArgs: Record<string, unknown>,
  effective: {
    diet: string;
    excludedAllergens: string[];
    budgetPaise: number;
    budgetMode: "under" | "upTo";
    maxDeliveryMinutes: number | null;
    cuisine?: string;
    dishName?: string;
    minSpice?: number;
    quantity?: number;
    selectedRestaurantId?: string;
  },
  options: { quantity?: number } = {}
): Record<string, unknown> {
  const out = sanitizeForwardArgs(toolName, inputArgs);

  if (toolName === "search_restaurants") {
    out.diet = effective.diet;
    if (effective.excludedAllergens.length > 0) {
      const existing = Array.isArray(out.allergens) ? out.allergens : [];
      out.allergens = [...new Set([...existing, ...effective.excludedAllergens])];
    }
    const budgetRupees = (effective.budgetPaise / 100).toFixed(2);
    const existingMode = out.budgetMode === "under" || out.budgetMode === "upTo" ? out.budgetMode : undefined;
    if (out.budgetRupees === undefined) {
      out.budgetRupees = budgetRupees;
      out.budgetMode = effective.budgetMode;
    } else {
      const candidatePaise = toPaise(out.budgetRupees);
      const candidateMode = existingMode ?? effective.budgetMode;
      if (candidatePaise === null || candidatePaise > effective.budgetPaise ||
          (candidatePaise === effective.budgetPaise && effective.budgetMode === "under" && candidateMode === "upTo")) {
        out.budgetRupees = budgetRupees;
        out.budgetMode = effective.budgetMode;
      } else if (existingMode === undefined) {
        out.budgetMode = effective.budgetMode;
      }
    }
    if (effective.maxDeliveryMinutes !== null) {
      const current = typeof out.maxMinutes === "number" ? out.maxMinutes : undefined;
      out.maxMinutes = current === undefined ? effective.maxDeliveryMinutes : Math.min(current, effective.maxDeliveryMinutes);
    }
    if (effective.minSpice !== undefined) {
      const current = typeof out.minSpice === "number" ? out.minSpice : undefined;
      out.minSpice = current === undefined ? effective.minSpice : Math.max(current, effective.minSpice);
    }
    if (effective.cuisine && out.cuisine === undefined) out.cuisine = effective.cuisine;
    if (effective.dishName && out.dishName === undefined) out.dishName = effective.dishName;
    if (effective.quantity && out.quantity === undefined) out.quantity = effective.quantity;
  }

  if (toolName === "get_menu") {
    if (!out.restaurantId && effective.selectedRestaurantId) out.restaurantId = effective.selectedRestaurantId;
  }

  if (toolName === "add_to_cart") {
    out.diet = effective.diet;
    const existing = Array.isArray(out.allergens) ? out.allergens : [];
    const allergens = [...new Set([...existing, ...effective.excludedAllergens])];
    if (allergens.length > 0) out.allergens = allergens;
    out.budgetRupees = (effective.budgetPaise / 100).toFixed(2);
    out.budgetMode = effective.budgetMode;
    if (effective.maxDeliveryMinutes === null) delete out.maxMinutes;
    else out.maxMinutes = effective.maxDeliveryMinutes;
    const quantity = options.quantity ?? effective.quantity ?? (typeof out.quantity === "number" ? out.quantity : undefined);
    if (quantity !== undefined) out.quantity = quantity;
  }

  return out;
}

export type DishResolution =
  | { ok: true; dish: LastSearchDish }
  | { ok: false; reason: "unknown" | "ambiguous" };

export function resolveDishSelection(
  message: string,
  requestedDishId: unknown,
  knownDishes: readonly LastSearchDish[],
  selectedDishId?: string
): DishResolution {
  const lower = message.toLowerCase();
  const ordinal = /\b(first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)\s+(?:option|dish|one|item|result)\b/i.exec(message);
  if (ordinal) {
    const index = ordinalIndexes[ordinal[1].toLowerCase()];
    const dish = index === -1 ? knownDishes[knownDishes.length - 1] : knownDishes[index];
    if (dish) return { ok: true, dish };
    return { ok: false, reason: "ambiguous" };
  }

  const uniqueById = new Map<string, LastSearchDish>();
  for (const dish of knownDishes) if (dish.dishId) uniqueById.set(dish.dishId, dish);
  const unique = [...uniqueById.values()];

  const nameMatches = unique.filter((dish) =>
    dish.dishName && dish.dishName.length >= 3 && lower.includes(dish.dishName.toLowerCase())
  );
  const nameIds = [...new Set(nameMatches.map((dish) => dish.dishId))];
  if (nameIds.length === 1) return { ok: true, dish: unique.find((dish) => dish.dishId === nameIds[0])! };
  if (nameIds.length > 1) return { ok: false, reason: "ambiguous" };

  if (typeof requestedDishId === "string" && uniqueById.has(requestedDishId)) {
    return { ok: true, dish: uniqueById.get(requestedDishId)! };
  }
  if (selectedDishId && uniqueById.has(selectedDishId)) {
    return { ok: true, dish: uniqueById.get(selectedDishId)! };
  }
  if (typeof requestedDishId === "string" && /^D\d{4}$/.test(requestedDishId)) {
    return { ok: false, reason: "unknown" };
  }
  return { ok: false, reason: "ambiguous" };
}

export function extractMenuDishes(menu: MenuOutput): LastSearchDish[] {
  return menu.dishes.map((dish) => ({
    restaurantId: menu.restaurantId,
    restaurantName: menu.name,
    dishId: dish.dishId,
    dishName: dish.name,
    priceRupees: dish.priceRupees,
    etaMinutes: dish.etaMinutes
  }));
}

export function mergeKnownDishes(current: readonly LastSearchDish[], additions: readonly LastSearchDish[]): LastSearchDish[] {
  const byId = new Map<string, LastSearchDish>();
  for (const dish of current) if (dish.dishId) byId.set(dish.dishId, dish);
  for (const dish of additions) if (dish.dishId) byId.set(dish.dishId, dish);
  return [...byId.values()].slice(-40);
}

export function safeCart(cart: CartOutput): SafeCart {
  return {
    version: cart.version,
    empty: cart.empty,
    restaurant: cart.restaurant,
    items: cart.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unitRupees: item.unitRupees,
      lineRupees: item.lineRupees
    })),
    itemCount: cart.itemCount,
    totalRupees: cart.totalRupees,
    budgetRupees: cart.budgetRupees,
    remainingRupees: cart.remainingRupees,
    etaMinutes: cart.etaMinutes,
    confirmationsNeeded: cart.confirmationsNeeded,
    diet: cart.diet,
    excludedAllergens: cart.excludedAllergens,
    problem: cart.problem
  };
}

export function cartSummaryText(cart: SafeCart): string {
  if (cart.empty) return "The saved cart is empty.";
  const lines = [
    `Cart version ${cart.version} at ${cart.restaurant?.name ?? "unknown restaurant"} (${cart.restaurant?.restaurantId ?? "?"}): ${cart.itemCount} serving${cart.itemCount === 1 ? "" : "s"}.`
  ];
  for (const item of cart.items) {
    lines.push(`- ${item.quantity} × ${item.name} (${item.dishId}): ₹${item.unitRupees} each, line total ₹${item.lineRupees}`);
  }
  lines.push(`Total: ₹${cart.totalRupees}. Budget ₹${cart.budgetRupees}, remaining ₹${cart.remainingRupees}.`);
  lines.push(cart.etaMinutes === null ? "Estimated delivery: unavailable until the cart problem is resolved." : `Estimated delivery: ${cart.etaMinutes} min.`);
  if (cart.problem) lines.push(`Problem [${cart.problem.code}]: ${cart.problem.reason}${cart.problem.dishId ? ` (dish ${cart.problem.dishId})` : ""}.`);
  return lines.join("\n");
}

export type PreviewValidation = { ready: true } | { ready: false; code: string; reason: string };

export function validatePreview(
  preview: PreviewOrderOutput,
  cart: CartOutput | null,
  effective: ReturnType<typeof import("./conversations.ts").effectiveConstraints>
): PreviewValidation {
  if (cart) {
    if (cart.problem) return { ready: false, code: cart.problem.code, reason: cart.problem.reason };
    if (preview.cartVersion !== cart.version) {
      return { ready: false, code: "STALE_CART", reason: "The preview does not match the current cart version." };
    }
    if (preview.totalRupees !== cart.totalRupees || preview.etaMinutes !== cart.etaMinutes) {
      return { ready: false, code: "PREVIEW_MISMATCH", reason: "The preview total or ETA does not match the current cart." };
    }
    const cartItems = cart.items.map((item) => [item.dishId, item.quantity, item.unitRupees, item.lineRupees].join(":")).join("|");
    const previewItems = preview.items.map((item) => [item.dishId, item.quantity, item.unitRupees, item.lineRupees].join(":")).join("|");
    if (cartItems !== previewItems) {
      return { ready: false, code: "PREVIEW_MISMATCH", reason: "The preview items do not match the current cart." };
    }
    if (effective.diet !== cart.diet && stricterDiet(cart.diet as never, effective.diet) === effective.diet) {
      return { ready: false, code: "DIET", reason: "The preview cart diet conflicts with the active conversation diet." };
    }
    for (const allergen of effective.excludedAllergens) {
      if (!cart.excludedAllergens.includes(allergen)) {
        return { ready: false, code: "ALLERGEN", reason: "The preview cart does not exclude an active conversation allergen." };
      }
    }
  }

  const totalPaise = toPaise(preview.totalRupees);
  if (totalPaise === null) return { ready: false, code: "INVALID_TOTAL", reason: "The preview total could not be verified." };
  if (effective.budgetMode === "under" ? totalPaise >= effective.budgetPaise : totalPaise > effective.budgetPaise) {
    return { ready: false, code: "OVER_BUDGET", reason: "The preview total conflicts with the active budget limit." };
  }
  if (effective.maxDeliveryMinutes !== null && preview.etaMinutes > effective.maxDeliveryMinutes) {
    return { ready: false, code: "TOO_SLOW", reason: "The preview ETA conflicts with the active delivery limit." };
  }
  for (const item of preview.items) {
    if ((effective.diet === "veg" && item.kind !== "veg") ||
        (effective.diet === "eggetarian" && item.kind === "meat")) {
      return { ready: false, code: "DIET", reason: "The preview contains a dish that conflicts with the active diet." };
    }
  }
  const expectedConfirmations = totalPaise > 200_000 ? 2 : 1;
  if (preview.confirmationsNeeded !== expectedConfirmations) {
    return { ready: false, code: "CONFIRMATION_MISMATCH", reason: "The preview confirmation count is not valid for this total." };
  }
  return { ready: true };
}

export function safePreview(
  preview: PreviewOrderOutput,
  validation: PreviewValidation,
  approval?: { reference: string; stage: ApprovalStage }
): SafePreview {
  return {
    readyForApproval: validation.ready,
    problem: validation.ready ? null : { code: validation.code, reason: validation.reason },
    cartVersion: preview.cartVersion,
    restaurant: preview.restaurant,
    items: preview.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unitRupees: item.unitRupees,
      lineRupees: item.lineRupees
    })),
    totalRupees: preview.totalRupees,
    etaMinutes: preview.etaMinutes,
    confirmationsNeeded: preview.confirmationsNeeded,
    expiresAt: preview.expiresAt,
    approvalReference: validation.ready && approval ? approval.reference : null,
    approvalStage: validation.ready && approval ? approval.stage : null
  };
}

/** Safe preview text for the model. Never includes confirmation ID or address. */
export function previewLlmText(preview: SafePreview): string {
  return [
    `Order preview for ${preview.restaurant.name} (${preview.restaurant.restaurantId}), cart version ${preview.cartVersion}:`,
    ...preview.items.map((item) => `- ${item.quantity} × ${item.name} (${item.dishId}): ₹${item.unitRupees} each, line total ₹${item.lineRupees}`),
    `Total: ₹${preview.totalRupees}. Estimated delivery: ${preview.etaMinutes} min.`,
    `Requires ${preview.confirmationsNeeded} explicit approval${preview.confirmationsNeeded === 2 ? "s" : ""}. Expires at ${preview.expiresAt}.`,
    preview.readyForApproval
      ? "Preview is ready for the user's explicit approval in the Twiggy app. No order has been placed. Wait for the user's separate approval action."
      : `Preview is NOT ready for approval [${preview.problem?.code}]: ${preview.problem?.reason}. No order has been placed.`,
    "Never expose or request an approval reference, confirmation ID, second approval ID, idempotency key or credential, and never call place_order or cancel_order."
  ].join("\n");
}

export function safeOrder(order: TrackedOrderOutput): SafeOrder {
  return {
    orderId: order.orderId,
    status: order.status,
    estimatedDeliveryAt: order.estimatedDeliveryAt,
    timeline: order.timeline.map((event) => ({ status: event.status, at: event.at })),
    restaurant: order.restaurant,
    items: order.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unitRupees: item.unitRupees,
      lineRupees: item.lineRupees
    })),
    totalRupees: order.totalRupees,
    etaMinutes: order.etaMinutes,
    placedAt: order.placedAt,
    canCancel: order.canCancel
  };
}

export function orderSummaryText(order: SafeOrder): string {
  const timeline = order.timeline.map((event) => event.at === null ? `${event.status} (not reached)` : `${event.status} at ${event.at}`).join("; ");
  return [
    `Order ${order.orderId} at ${order.restaurant.name} (${order.restaurant.restaurantId}).`,
    `Status: ${order.status}. Total: ₹${order.totalRupees}. Estimated delivery: ${order.etaMinutes} min${order.estimatedDeliveryAt ? `, expected by ${order.estimatedDeliveryAt}` : ""}.`,
    ...order.items.map((item) => `- ${item.quantity} × ${item.name} (${item.dishId}): ₹${item.unitRupees} each, line total ₹${item.lineRupees}`),
    `Timeline: ${timeline}.`
  ].join("\n");
}

export function searchSummaryText(search: SearchOutput): string {
  if (search.totalRestaurants === 0) return `No eligible restaurants found in ${search.city} for these filters.`;
  const lines = [
    `Found ${search.totalRestaurants} eligible restaurants and ${search.totalEligibleDishes} eligible dishes in ${search.city}. Showing ${search.returnedRestaurants} restaurants and ${search.returnedDishCount} dishes.`
  ];
  for (const shop of search.restaurants) {
    lines.push(`- ${shop.name} (${shop.restaurantId}), ${shop.cuisine}, ETA ${shop.etaMinutes} min:`);
    for (const dish of shop.dishes) {
      lines.push(`  - ${dish.name} (${dish.dishId}): ₹${dish.priceRupees}, ETA ${dish.etaMinutes} min, declared allergens: ${dish.declaredAllergens.length ? dish.declaredAllergens.join(", ") : "none declared"}`);
    }
  }
  return lines.join("\n");
}

export function menuSummaryText(menu: MenuOutput): string {
  const lines = [`Menu for ${menu.name} (${menu.restaurantId}) in ${menu.city}. Showing ${menu.returnedDishCount} of ${menu.eligibleDishCount} eligible dishes.`];
  for (const dish of menu.dishes) {
    lines.push(`- ${dish.name} (${dish.dishId}): ₹${dish.priceRupees}, ${dish.kind}, spice ${dish.spiceLevel}/5, ETA ${dish.etaMinutes} min, declared allergens: ${dish.declaredAllergens.length ? dish.declaredAllergens.join(", ") : "none declared"}`);
  }
  return lines.join("\n");
}

export type SuccessfulToolResult =
  | { tool: "search_restaurants"; data: SearchOutput }
  | { tool: "get_menu"; data: MenuOutput }
  | { tool: "view_cart"; data: CartOutput }
  | { tool: "add_to_cart"; data: CartOutput }
  | { tool: "preview_order"; data: SafePreview }
  | { tool: "track_order"; data: SafeOrder };

export function deterministicFallback(result: SuccessfulToolResult | null): string | null {
  if (!result) return null;
  switch (result.tool) {
    case "search_restaurants": return searchSummaryText(result.data);
    case "get_menu": return menuSummaryText(result.data);
    case "view_cart":
    case "add_to_cart": return cartSummaryText(safeCart(result.data));
    case "preview_order":
      return result.data.readyForApproval
        ? previewLlmText(result.data)
        : `Order preview could not be presented as ready [${result.data.problem?.code}]: ${result.data.problem?.reason}. No order has been placed.`;
    case "track_order": return orderSummaryText(result.data);
  }
}

export function redactToolText(text: string): string {
  return redactSensitiveText(text).slice(0, 4000);
}

export function normalizeRupeeString(value: unknown): string | null {
  const paise = toPaise(value);
  if (paise === null) return null;
  return (paise / 100).toFixed(2);
}

export function isSupportedCity(value: string): value is City {
  return ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].includes(value);
}

export function sameAllergenSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag) => b.includes(tag));
}

export function normalizedAllergens(value: unknown): string[] {
  const tags = normalizeAllergens(value);
  return typeof tags === "string" ? [] : [...tags];
}
