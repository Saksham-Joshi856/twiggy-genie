import { validDeliveryMinutes } from "./preferences.ts";
import { foodConflict, type Food, type Profile } from "./food.ts";

export type Dish = Food & {
  restaurantId: string;
  pricePaise: number;
  prepMinutes: number;
};
type Line = { dish: Dish; quantity: number };
type Restaurant = { id: string; open: boolean; distanceKm: number };
type Limits = { maxPaise?: number; maxMinutes?: number };

type QuoteError =
  | NonNullable<ReturnType<typeof foodConflict>>
  | "EMPTY_CART" | "CLOSED" | "MIXED_RESTAURANTS" | "OVER_BUDGET" | "TOO_SLOW"
  | "INVALID_INPUT" | "INVALID_LINE" | "INVALID_TOTAL";

type Quote =
  | { error?: never; totalPaise: number; etaMinutes: number; confirmationsNeeded: 1 | 2 }
  | { error: QuoteError; totalPaise?: number; etaMinutes?: number; confirmationsNeeded?: never };

export function nonNegativeInt(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}

// Assume parallel prep and a constant travel speed of 20 km/h.
export function deliveryMinutes(distanceKm: number, prepMinutes: number) {
  return prepMinutes + Math.ceil(distanceKm * 60 / 20);
}

// Call this with trusted restaurant and dish records, never prices from the client.
export function quoteCart(
  profile: Profile, restaurant: Restaurant, lines: Line[], limits: Limits = {}
): Quote {
  if (!lines.length) return { error: "EMPTY_CART" };
  if (restaurant.open !== true) return { error: "CLOSED" };
  if (!Number.isFinite(restaurant.distanceKm) || restaurant.distanceKm < 0 ||
      !nonNegativeInt(profile.budgetPaise) ||
      (profile.maxDeliveryMinutes != null && !validDeliveryMinutes(profile.maxDeliveryMinutes)) ||
      (limits.maxPaise !== undefined && !nonNegativeInt(limits.maxPaise)) ||
      (limits.maxMinutes !== undefined && !nonNegativeInt(limits.maxMinutes))) {
    return { error: "INVALID_INPUT" };
  }

  let totalPaise = 0;
  let prepMinutes = 0;
  for (const { dish, quantity } of lines) {
    if (dish.restaurantId !== restaurant.id) return { error: "MIXED_RESTAURANTS" };
    const conflict = foodConflict(profile, dish);
    if (conflict) return { error: conflict };
    if (!nonNegativeInt(quantity) || quantity === 0 ||
        !nonNegativeInt(dish.pricePaise) || dish.pricePaise === 0 ||
        !nonNegativeInt(dish.prepMinutes)) {
      return { error: "INVALID_LINE" };
    }
    totalPaise += dish.pricePaise * quantity;
    if (!Number.isSafeInteger(totalPaise)) return { error: "INVALID_TOTAL" };
    prepMinutes = Math.max(prepMinutes, dish.prepMinutes);
  }

  const cap = Math.min(profile.budgetPaise, limits.maxPaise ?? profile.budgetPaise);
  if (totalPaise > cap) return { error: "OVER_BUDGET", totalPaise };

  const etaMinutes = deliveryMinutes(restaurant.distanceKm, prepMinutes);
  if (!Number.isSafeInteger(etaMinutes)) return { error: "INVALID_INPUT" };
  const deadline = Math.min(profile.maxDeliveryMinutes ?? Infinity, limits.maxMinutes ?? Infinity);
  if (etaMinutes > deadline) {
    return { error: "TOO_SLOW", etaMinutes };
  }

  return { totalPaise, etaMinutes, confirmationsNeeded: totalPaise > 200_000 ? 2 : 1 };
}
