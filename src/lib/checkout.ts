import "server-only";
import { simulationSpeed } from "../commerce/orders.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { digest } from "../auth/credentials.ts";
import { destinations } from "../commerce/preferences.ts";
import {
  approvalStep, checkoutTerms, expired, failure, previewLifetimeMs, recheck, stale,
  type Approval, type CheckoutResult, type CheckoutService
} from "../commerce/checkout.ts";
import { loadCart, lockOwner, type Transaction } from "./cart.ts";
import { getPrisma } from "./prisma.ts";

const receipt = {
  id: true, status: true, placedAt: true, totalPaise: true, etaMinutes: true,
  deliveryAddress: true, deliveryCity: true
} as const;

async function now(tx: Transaction) {
  const [clock] = await tx.$queryRaw<{ instant: Date }[]>`SELECT clock_timestamp() AS instant`;
  return clock.instant;
}

// The profile lock serializes all writers for this owner. Hold shared locks
// on menu rows during the quote to prevent a concurrent closure or reprice.
async function checkoutCart(tx: Transaction, owner: string) {
  await tx.$queryRaw`
    SELECT d.id FROM "Cart" c
    JOIN "CartItem" i ON i."cartId" = c.id
    JOIN "Dish" d ON d.id = i."dishId"
    JOIN "Restaurant" r ON r.id = d."restaurantId"
    WHERE c."userId" = ${owner}::uuid ORDER BY d.id
    FOR UPDATE OF c FOR SHARE OF d, r`;
  return loadCart(tx, owner);
}

async function preview(tx: Transaction, userId: string, expected?: number): Promise<CheckoutResult> {
  const { current, profile, cartId } = await checkoutCart(tx, userId);
  if (expected !== undefined && current.version !== expected) return stale();
  const terms = checkoutTerms(profile, current);
  if (terms.state === "rejected") return terms;
  if (!cartId) return stale();

  const { summary, snapshot } = terms;
  const confirmationId = "ord_" + randomBytes(32).toString("base64url");
  const createdAt = await now(tx);
  const expiresAt = new Date(createdAt.getTime() + previewLifetimeMs);
  await tx.orderPreview.create({
    data: {
      userId, cartId, cartVersion: current.version, snapshot, createdAt, expiresAt,
      confirmationTokenHash: digest(confirmationId), confirmationsNeeded: summary.confirmationsNeeded,
      totalPaise: summary.totalPaise, deliveryCity: profile.city, deliveryAddress: profile.deliveryAddress,
      ...destinations[profile.city]
    },
    select: { id: true }
  });
  return { state: "preview", preview: { ...summary, confirmationId, expiresAt: expiresAt.toISOString() } };
}

async function place(tx: Transaction, userId: string, action: Approval): Promise<CheckoutResult> {
  if (action.approved !== true || !action.confirmationId || !action.idempotencyKey) {
    return failure("APPROVAL_REQUIRED", "Review the order and explicitly confirm it.");
  }
  const confirmationTokenHash = digest(action.confirmationId);
  const saved = await tx.orderPreview.findUnique({ where: { confirmationTokenHash, userId } });
  if (!saved) return failure("INVALID_CONFIRMATION", "Request a new preview for this account.");

  const keyHash = digest(action.idempotencyKey);
  const step = approvalStep(saved, keyHash, action.secondApprovalId, await now(tx));
  if (step.state === "rejected") return step;
  if (step.state === "replay") {
    // A receipt lookup must never touch a later cart.
    const order = await tx.order.findUniqueOrThrow({ where: { previewId: saved.id, userId }, select: receipt });
    return { state: "placed", replayed: true, order: { ...order, placedAt: order.placedAt.toISOString() } };
  }
  if (!saved.idempotencyKeyHash) {
    const prior = await tx.orderPreview.findFirst({
      where: { userId, idempotencyKeyHash: keyHash }, select: { id: true }
    });
    if (prior) return failure("KEY_CONFLICT", "Use a new checkout key for a new preview.");
  }
  const { current, profile, cartId } = await checkoutCart(tx, userId);
  if (saved.cartId !== cartId) return stale();
  const terms = recheck(saved, profile, current);
  if (terms.state === "rejected") return terms;
  const { summary } = terms;
  if (summary.totalPaise !== saved.totalPaise || summary.deliveryAddress !== saved.deliveryAddress ||
      summary.deliveryCity !== saved.deliveryCity) return stale();

  if (step.state === "ask") {
    const secondApprovalId = saved.secondApprovalId ?? randomUUID();
    const changed = await tx.$executeRaw`
      UPDATE "OrderPreview" SET "confirmationsCompleted" = 1,
        "idempotencyKeyHash" = ${keyHash}, "secondApprovalId" = ${secondApprovalId}::uuid
      WHERE id = ${saved.id}::uuid AND "userId" = ${userId}::uuid
        AND "consumedAt" IS NULL AND "expiresAt" > clock_timestamp()
        AND "confirmationsNeeded" = 2 AND "confirmationsCompleted" = ${saved.confirmationsCompleted}`;
    if (changed !== 1) return expired();
    return { state: "confirm_again", secondApprovalId };
  }

  // Test expiry again after any lock wait. Use the same database instant
  // for the deadline check, consumption and the new order's placement time.
  const [used] = await tx.$queryRaw<{ consumedAt: Date }[]>`
    WITH stamp AS MATERIALIZED (SELECT date_trunc('milliseconds', clock_timestamp()) AS time)
    UPDATE "OrderPreview" p SET "consumedAt" = stamp.time,
      "confirmationsCompleted" = p."confirmationsNeeded", "idempotencyKeyHash" = ${keyHash}
    FROM stamp WHERE p.id = ${saved.id}::uuid AND p."userId" = ${userId}::uuid
      AND p."consumedAt" IS NULL AND p."expiresAt" > stamp.time
      AND p."confirmationsCompleted" = p."confirmationsNeeded" - 1
    RETURNING p."consumedAt"`;
  if (!used) return expired();
  const lines = summary.items.map(item => ({
    dishId: item.dishId, dishName: item.name, unitPricePaise: item.unitPaise, quantity: item.quantity
  }));
  if (!lines.length || lines.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0) !== saved.totalPaise) {
    throw new Error("Invalid order lines");
  }
  const order = await tx.order.create({
    data: {
      userId, previewId: saved.id, restaurantId: summary.restaurant.id, totalPaise: summary.totalPaise,
      deliveryCity: summary.deliveryCity, deliveryAddress: summary.deliveryAddress, etaMinutes: summary.etaMinutes,
      simulationSpeed: simulationSpeed(process.env.ORDER_SIMULATION_SPEED),
      placedAt: used.consumedAt, items: { create: lines }
    },
    select: receipt
  });
  await tx.cart.update({
    where: { id: cartId, userId, version: saved.cartVersion },
    data: {
      items: { deleteMany: {} }, restaurantId: null, version: { increment: 1 },
      maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: []
    },
    select: { id: true }
  });
  return { state: "placed", replayed: false, order: { ...order, placedAt: order.placedAt.toISOString() } };
}

export const runCheckout: CheckoutService = (userId, action) =>
  getPrisma().$transaction(async tx => {
    await lockOwner(tx, userId);
    return action.type === "preview" ? preview(tx, userId, action.cartVersion) : place(tx, userId, action);
  }, { isolationLevel: "ReadCommitted", maxWait: 10000, timeout: 20000 });
