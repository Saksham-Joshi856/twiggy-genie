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
const dish = { dishId: "D2114" };
const preview = "orders/preview";
const place = "orders/place";
const add = "cart/items";
const key = randomUUID();
function approve(confirmationId: string, idempotencyKey = key) {
  return { confirmationId, approved: true, idempotencyKey };
}

await first(preview, {}, 409, "EMPTY_CART");
await first(place, { approved: true, idempotencyKey: key }, 400, "INVALID_INPUT");
await first(add, dish);
const initial = (await first(preview, {})).preview;
assert.equal(initial.totalPaise, 27200);
assert.equal(initial.etaMinutes, 20);
assert.equal(initial.items[0].dishId, dish.dishId);
assert.equal(initial.confirmationsNeeded, 1);
assert.ok(initial.confirmationId && initial.deliveryAddress);
const old = approve(initial.confirmationId);
await first(place, { ...old, approved: false }, 400, "INVALID_INPUT");
await other(place, old, 404, "INVALID_CONFIRMATION");
await first(add, dish);
await first(place, old, 409, "STALE_PREVIEW");
assert.equal((await first("cart")).cart.itemCount, 2);
console.log("Empty cart, explicit consent, owner isolation and stale preview passed");

const current = (await first(preview, {})).preview;
const request = approve(current.confirmationId);
const results = await Promise.all([first(place, request), first(place, request)]);
assert.equal(results[0].order.status, "PLACED");
assert.equal(results[0].order.totalPaise, 54400);
assert.equal(results[0].order.id, results[1].order.id);
assert.deepEqual(results.map(r => r.replayed).sort(), [false, true]);
assert.equal((await first("cart")).cart.itemCount, 0);
await first(place, approve(current.confirmationId, randomUUID()), 409, "KEY_CONFLICT");
await first(add, dish);
assert.equal((await first(place, request)).order.id, results[0].order.id);
assert.equal((await first("cart")).cart.itemCount, 1);
const next = (await first(preview, {})).preview;
await first(place, approve(next.confirmationId), 409, "KEY_CONFLICT");
console.log("Concurrent placement, same receipt, key conflicts and later cart protection passed");

await other(add, { ...dish, quantity: 8 });
const large = (await other(preview, {})).preview;
assert.equal(large.totalPaise, 217600);
assert.equal(large.confirmationsNeeded, 2);
// The previous account's key is valid for this independent owner.
const one = approve(large.confirmationId);
await other(place, { ...one, secondApprovalId: randomUUID() }, 409, "INVALID_APPROVAL");
const [a, b] = await Promise.all([other(place, one, 202), other(place, one, 202)]);
assert.equal(a.state, "confirm_again");
assert.ok(a.secondApprovalId && a.secondApprovalId === b.secondApprovalId);
assert.ok(!a.order && !b.order);
assert.equal((await other("cart")).cart.itemCount, 8);
await other(place, { ...one, secondApprovalId: randomUUID() }, 409, "INVALID_APPROVAL");
const two = { ...one, secondApprovalId: a.secondApprovalId };
const final = await other(place, two);
assert.equal(final.order.totalPaise, 217600);
assert.notEqual(final.order.id, results[0].order.id);
assert.equal((await other(place, two)).order.id, final.order.id);
assert.equal((await other("cart")).cart.itemCount, 0);
console.log("₹2,176 double approval, stage-one retry and owner-scoped keys passed");
