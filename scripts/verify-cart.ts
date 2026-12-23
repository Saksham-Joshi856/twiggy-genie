// Local smoke test. Creates two fresh evaluation users in the app's configured database.
import assert from "node:assert/strict";
import type { CartView } from "../src/commerce/cart.ts";

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid local port");
const base = "http://127.0.0.1:" + port;

async function evaluationUser() {
  const response = await fetch(base + "/api/eval/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000 })
  });
  assert.equal(response.status, 200, "Evaluation token request failed");
  const { token } = await response.json();
  assert.ok(typeof token === "string" && token.length > 0);
  return async (method = "GET", path = "", body?: object, version?: number, expectedError?: string) => {
    const response = await fetch(base + "/api/cart" + path, {
      method, headers: {
        Authorization: "Bearer " + token,
        ...(body && { "Content-Type": "application/json" }),
        ...(version !== undefined && { "If-Match": '"' + version + '"' })
      }, body: body && JSON.stringify(body)
    });
    const data = await response.json();
    const expected = expectedError === "STALE_CART" ? 412 : expectedError ? 409 : 200;
    assert.equal(response.status, expected, method + " cart" + path + " returned " + response.status);
    assert.equal(data.error?.code, expectedError);
    if (expectedError) assert.ok(data.error.reason);
    assert.ok(data.cart && Array.isArray(data.cart.items));
    return data.cart as CartView;
  };
}

const first = await evaluationUser();
const second = await evaluationUser();
const dish = { dishId: "D2114" };
const line = "/items/" + dish.dishId;
const empty = await first();
assert.equal(empty.itemCount, 0);
for (const [dishId, code] of [["D0301", "CLOSED"], ["D0002", "DIET"], ["D0010", "ALLERGEN"]]) {
  const blocked = await first("POST", "/items", { dishId, diet: "nonveg", allergens: [] }, 0, code);
  assert.deepEqual(blocked, empty);
}
assert.deepEqual(await first("POST", "/items", { ...dish, maxMinutes: 19 }, 0, "TOO_SLOW"), empty);
console.log("Closed restaurant, diet, declared peanut and ETA checks passed");
await Promise.all([first("POST", "/items", dish), first("POST", "/items", dish)]);
const pair = await first();
assert.equal(pair.version, 2);
assert.equal(pair.items.length, 1);
assert.equal(pair.itemCount, 2);
assert.equal(pair.totalPaise, 54400);
assert.equal(pair.etaMinutes, 20);
assert.equal((await second()).itemCount, 0);
console.log("Concurrent adds, persistence, price, ETA and owner isolation passed");
assert.deepEqual(await first("POST", "/items", { dishId: "D0001" }, 2, "MIXED_RESTAURANTS"), pair);
assert.deepEqual(await first("DELETE", "", undefined, 1, "STALE_CART"), pair);
assert.deepEqual(await first("PATCH", line, { quantity: 4 }, 2, "OVER_BUDGET"), pair);
assert.deepEqual(await first(), pair);
assert.equal((await first("PATCH", line, { quantity: 1 }, 2)).totalPaise, 27200);
assert.equal((await first("DELETE", line)).restaurant, null);
console.log("Stale clear, over-budget rollback, quantity and removal passed");
const single = await first("POST", "/items", { ...dish, budgetRupees: "300", budgetMode: "under" });
assert.equal(single.budgetPaise, 29999);
assert.deepEqual(await first(), single);
assert.deepEqual(await first("POST", "/items", dish, single.version, "OVER_BUDGET"), single);
assert.equal((await first("DELETE")).itemCount, 0);
assert.equal((await first()).budgetPaise, 100000);
console.log("Saved strict budget and reset after clear passed");
