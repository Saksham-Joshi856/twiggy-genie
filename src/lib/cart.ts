import "server-only";
import type { Prisma } from "../generated/prisma/client.ts";
import { emptyCart, planCart, type CartService, type Draft } from "../commerce/cart.ts";
import { publicFields, identity } from "./accounts.ts";
import { getPrisma } from "./prisma.ts";

export type Transaction = Prisma.TransactionClient;

// A profile exists before the first item. All cart writers, including checkout,
// acquire this lock first so profile edits and cart changes take turns.
export async function lockOwner(tx: Transaction, userId: string) {
  await tx.$queryRaw`SELECT "userId" FROM "Profile" WHERE "userId" = ${userId}::uuid FOR UPDATE`;
}

export async function loadCart(tx: Transaction, userId: string, addId?: string) {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { ...publicFields, cart: { include: { items: { orderBy: { dishId: "asc" } } } } }
  });
  const saved = user.cart;
  const ids = new Set(saved?.items.map(item => item.dishId));
  if (addId) ids.add(addId);
  const dishes = ids.size ? await tx.dish.findMany({
    where: { id: { in: [...ids] } },
    select: {
      id: true, name: true, restaurantId: true, kind: true, pricePaise: true,
      prepMinutes: true, jainFriendly: true, allergens: true,
      restaurant: { select: { id: true, name: true, city: true, open: true, lat: true, lng: true } }
    }
  }) : [];
  const byId = new Map(dishes.map(dish => [dish.id, dish]));
  const current: Draft = saved ? {
    version: saved.version, maxPaise: saved.maxPaise, maxMinutes: saved.maxMinutes,
    requestedDiet: saved.requestedDiet, excludedAllergens: saved.excludedAllergens,
    items: saved.items.map(({ dishId, quantity }) => {
      const dish = byId.get(dishId);
      if (!dish || dish.restaurantId !== saved.restaurantId) throw new Error("Inconsistent cart");
      return { dish, quantity };
    })
  } : emptyCart();
  return {
    cartId: saved?.id, profile: identity(user).profile, current,
    candidate: addId ? byId.get(addId) : undefined
  };
}

export const runCart: CartService = (userId, action, expectedVersion) =>
  getPrisma().$transaction(async tx => {
    if (action.type !== "read") await lockOwner(tx, userId);
    const { current, profile, candidate } = await loadCart(tx, userId,
      action.type === "add" ? action.dishId : undefined);
    const { cart, error, next } = planCart(profile, current, action, candidate, expectedVersion);
    if (!next) return { cart, error };

    const fields = {
      version: next.version, restaurantId: cart.restaurant?.id ?? null,
      maxPaise: next.maxPaise, maxMinutes: next.maxMinutes,
      requestedDiet: next.requestedDiet, excludedAllergens: next.excludedAllergens
    };
    const { id: cartId } = await tx.cart.upsert({
      where: { userId }, create: { userId, ...fields }, update: fields, select: { id: true }
    });
    if (action.type === "clear") {
      await tx.cartItem.deleteMany({ where: { cartId } });
    } else if ("dishId" in action) {
      const { dishId } = action;
      const where = { cartId_dishId: { cartId, dishId } };
      if (action.type === "remove") {
        await tx.cartItem.delete({ where });
      } else {
        const quantity = next.items.find(item => item.dish.id === dishId)!.quantity;
        await tx.cartItem.upsert({ where, create: { cartId, dishId, quantity }, update: { quantity } });
      }
    }
    return { cart };
  }, {
    isolationLevel: action.type === "read" ? "RepeatableRead" : "ReadCommitted",
    maxWait: 10000, timeout: 15000
  });
