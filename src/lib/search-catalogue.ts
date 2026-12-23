import assert from "node:assert/strict";
import type { Prisma, PrismaClient } from "../generated/prisma/client.ts";
import { isOfficialAllergen } from "../commerce/food.ts";
import { nonNegativeInt } from "../commerce/quote.ts";
import type { SearchCatalogue } from "../commerce/search.ts";

const select = {
  id: true, name: true, city: true, cuisine: true, open: true,
  lat: true, lng: true, rating: true,
  dishes: { select: {
    id: true, restaurantId: true, name: true, kind: true, jainFriendly: true,
    allergens: true, spiceLevel: true, pricePaise: true, prepMinutes: true
  } }
} satisfies Prisma.RestaurantSelect;

type Menu = Prisma.RestaurantGetPayload<{ select: typeof select }>;

export async function readSearchCatalogue(db: PrismaClient, city: string) {
  // Prisma batches the related dishes across all matching restaurant IDs.
  const menus = await db.restaurant.findMany({ where: { city, open: true }, select });
  if (!menus.length && !await db.dish.findFirst({ select: { id: true } })) {
    throw new Error("Catalogue is empty");
  }
  return mapMenus(menus);
}

// Read one restaurant, including a closed one, so the service can report
// why it is unavailable instead of treating the ID as unknown.
export async function readRestaurantMenu(db: PrismaClient, restaurantId: string) {
  const menu = await db.restaurant.findUnique({ where: { id: restaurantId }, select });
  return menu ? mapMenus([menu]) : null;
}

// Fail closed on incomplete records. In particular, never default missing
// allergen data to an empty array or replace a valid spice level of zero.
export function mapMenus(menus: Menu[]): SearchCatalogue {
  const restaurants = new Map<string, Omit<Menu, "dishes">>();
  const dishes = new Map<string, Menu["dishes"][number]>();
  for (const { dishes: items, ...shop } of menus) {
    assert(/^R\d{3}$/.test(shop.id) && !restaurants.has(shop.id));
    assert(shop.name.trim() && shop.city.trim() && shop.cuisine.trim());
    assert(typeof shop.open === "boolean" && Number.isFinite(shop.rating) && shop.rating >= 0 && shop.rating <= 5);
    assert(Number.isFinite(shop.lat) && Math.abs(shop.lat) <= 90);
    assert(Number.isFinite(shop.lng) && Math.abs(shop.lng) <= 180);
    assert(items.length > 0);
    restaurants.set(shop.id, shop);
    for (const item of items) {
      assert(/^D\d{4}$/.test(item.id) && !dishes.has(item.id));
      assert(item.restaurantId === shop.id && item.name.trim());
      assert(["veg", "egg", "meat"].includes(item.kind));
      assert(typeof item.jainFriendly === "boolean" && (!item.jainFriendly || item.kind === "veg"));
      assert(Array.isArray(item.allergens) && item.allergens.every(isOfficialAllergen));
      assert(nonNegativeInt(item.spiceLevel) && item.spiceLevel <= 5);
      assert(nonNegativeInt(item.pricePaise) && item.pricePaise > 0 && nonNegativeInt(item.prepMinutes));
      dishes.set(item.id, item);
    }
  }
  return { restaurants, dishes };
}
