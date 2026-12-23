// Only use with a local development server. Creates two evaluation users and two simulated orders.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid local port");
const base = "http://127.0.0.1:" + port + "/api/";

async function account() {
  const response = await fetch(base + "eval/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 3000 })
  });
  assert.equal(response.status, 200);
  const { token } = await response.json();
  assert.ok(token);
  return async (route: string, body?: object, status = 200, expectedError?: string) => {
    const result = await fetch(base + route, {
      method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body && JSON.stringify(body)
    });
    const data = await result.json();
    assert.equal(result.status, status, route + " returned " + result.status + " " + (data.error?.code ?? ""));
    assert.equal(data.error?.code, expectedError);
    return data;
  };
}

const first = await account();
const other = await account();
assert.deepEqual(await first("orders"), { orders: [], next: null });

async function buy() {
  await first("cart/items", { dishId: "D2114" });
  const { preview } = await first("orders/preview", {});
  const { order } = await first("orders/place", {
    confirmationId: preview.confirmationId, approved: true, idempotencyKey: randomUUID()
  });
  return "orders/" + order.id;
}

const path = await buy();
const { order } = await first(path);
assert.equal(order.totalPaise, 27200);
assert.equal(order.items[0].dishId, "D2114");
assert.equal(order.timeline[0].at, order.placedAt);
assert.equal(order.canCancel, true, "Use normal speed for this check");
assert.deepEqual(order.timeline.map((event: { status: string }) => event.status),
  ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
const confirm = { confirmed: true };
await other(path, undefined, 404, "ORDER_NOT_FOUND");
await other(path + "/cancel", confirm, 404, "ORDER_NOT_FOUND");
await other("orders?before=" + order.id, undefined, 404, "ORDER_NOT_FOUND");
await first(path + "/cancel", {}, 400, "INVALID_INPUT");
assert.equal((await first(path)).order.canCancel, true);
console.log("Receipt, timeline, owner isolation and explicit cancellation passed");

const cancel = () => first(path + "/cancel", confirm);
const [a, b] = await Promise.all([cancel(), cancel()]);
assert.equal(a.order.status, "CANCELLED");
assert.equal(a.order.canCancel, false);
assert.equal(a.order.estimatedDeliveryAt, null);
assert.ok(a.order.timeline.at(-1).at);
assert.deepEqual(a, b);
assert.deepEqual(await first(path), a);
console.log("Concurrent cancellations returned the same stored timeline");

const second = await buy();
const history = await first("orders");
assert.equal(history.orders.length, 2);
assert.equal("orders/" + history.orders[0].id, second);
assert.deepEqual(history.orders[1], a.order);
assert.deepEqual((await first("orders?before=" + history.orders[0].id)).orders, [a.order]);
assert.deepEqual((await other("orders")).orders, []);
console.log("History order, cursor and isolation passed");
