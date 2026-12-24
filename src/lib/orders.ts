import "server-only";
import { advance, type TrackingService, type TrackedOrder } from "../commerce/orders.ts";
import { getPrisma } from "./prisma.ts";

const pageSize = 10;

export const runTracking: TrackingService = (userId, action) => getPrisma().$transaction(async tx => {
  // A stable (time, ID) cursor prevents new purchases from shifting later pages.
  let ids: { id: string }[];
  if (action.type === "history") {
    const cursor = action.before ? await tx.order.findFirst({
      where: { userId, id: action.before }, select: { id: true, placedAt: true }
    }) : null;
    if (action.before && !cursor) return null;
    ids = await tx.$queryRaw`
      SELECT id FROM "Order" WHERE "userId" = ${userId}::uuid
      AND (${cursor?.id ?? null}::uuid IS NULL OR ("placedAt", id) <
        (${cursor?.placedAt ?? null}::timestamptz, ${cursor?.id ?? null}::uuid))
      ORDER BY "placedAt" DESC, id DESC LIMIT ${pageSize + 1} FOR UPDATE`;
  } else {
    ids = await tx.$queryRaw`
      SELECT id FROM "Order" WHERE "userId" = ${userId}::uuid AND id = ${action.id}::uuid FOR UPDATE`;
    if (!ids.length) return null;
  }

  // Read the database clock after obtaining locks. Even a cancellation that
  // waited behind another request must respect the preparation cutoff.
  const rows = await tx.order.findMany({
    where: { userId, id: { in: ids.slice(0, pageSize).map(row => row.id) } },
    orderBy: [{ placedAt: "desc" }, { id: "desc" }],
    include: {
      restaurant: { select: { name: true } },
      items: { orderBy: { dishId: "asc" }, select: {
        dishId: true, dishName: true, unitPricePaise: true, quantity: true
      } }
    }
  });
  const [clock] = await tx.$queryRaw<{ instant: Date }[]>`SELECT clock_timestamp() AS instant`;
  const orders: TrackedOrder[] = [];
  for (const row of rows) {
    const { change, view } = advance(row, clock.instant, action.type === "cancel");
    if (change) await tx.order.update({ where: { id: row.id, userId }, data: change });
    orders.push({
      ...view, id: row.id, placedAt: row.placedAt.toISOString(),
      restaurantId: row.restaurantId, restaurant: row.restaurant.name,
      totalPaise: row.totalPaise, deliveryCity: row.deliveryCity, items: row.items,
      etaMinutes: row.etaMinutes, simulationSpeed: row.simulationSpeed
    });
  }
  if (action.type !== "history") return { order: orders[0] };
  return { orders, next: ids.length > pageSize ? orders[pageSize - 1].id : null };
}, { timeout: 15000 });
