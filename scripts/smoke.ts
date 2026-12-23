// Run with Node 24. Only --place-demo may create an evaluation user and a simulated order.
import { randomUUID } from "node:crypto";
import { demos } from "./demo-accounts.ts";
import type { TrackedOrder } from "../src/commerce/orders.ts";

class CheckFailed extends Error {}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CheckFailed(message);
}

function target() {
  const value = process.env.BASE_URL?.trim();
  const message = "Set BASE_URL to the HTTPS site origin or a local HTTP origin.";
  check(value && URL.canParse(value), message);
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  check(url.protocol === "https:" || (local && url.protocol === "http:"), message);
  check(!url.username && !url.password && url.href === url.origin + "/", message);
  return url.origin;
}

async function run() {
  const args = process.argv.slice(2);
  check(!args.length || (args.length === 1 && args[0] === "--place-demo"), "Use only --place-demo or no flags.");
  const origin = target();
  console.log("Checking", origin);

  async function api(path: string, body?: object, headers: Record<string, string> = {}) {
    const label = path.startsWith("orders/") && !body ? "order tracking" : path;
    const response = await fetch(origin + "/api/" + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: { Origin: origin, "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body)
    }).catch(() => { throw new CheckFailed(label + " could not connect, timed out or redirected."); });
    check(response.status === 200, label + " returned HTTP " + response.status);
    const data = await response.json().catch(() => null);
    check(data && typeof data === "object", label + " did not return a JSON object.");
    return { data, headers: response.headers };
  }

  const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"] };
  const filters = { ...profile, budgetRupees: "300.00", budgetMode: "under", minSpice: 4 };
  const dishId = "D2114";
  for (const maxMinutes of [30, 25]) {
    const { data: { results } } = await api("search", { ...filters, maxMinutes });
    const count = maxMinutes === 30 ? 4 : 1;
    check(Array.isArray(results) && results.length === count, "Unexpected search count at " + maxMinutes + " min.");
    check(results[0]?.dishId === dishId && results[0].totalPaise === 27200 &&
      results[0].etaMinutes === 20 && results[0].kind === "veg", "Unexpected first dish.");
  }
  console.log("PASS Bengaluru search at 30 and 25 minutes");

  // Use only the published demo login. Leave its cart and order history alone.
  const { email, password } = demos[0];
  const login = await api("auth/login", { email, password });
  const cookie = login.headers.getSetCookie().find(c => c.startsWith("twiggy_session="))?.split(";")[0];
  check(cookie, "Login did not set the session cookie.");
  try {
    const { data: { user } } = await api("auth/session", undefined, { cookie });
    check(user?.publicDemo === true && user.viewKey && user.viewKey === login.data.user?.viewKey,
      "Could not verify the demo session.");
  } finally {
    await api("auth/logout", {}, { cookie });
  }
  check((await api("auth/session", undefined, { cookie })).data.user === null, "Session survived logout.");
  console.log("PASS Demo login, session and logout");
  if (!args.length) {
    console.log("Checkout skipped. Add --place-demo to create one evaluation user and simulate a ₹272 order.");
    return;
  }

  const { data: { token } } = await api("eval/token", { ...profile, budget: 300 });
  check(typeof token === "string" && /^eval_[\w-]{43}$/.test(token), "Invalid evaluation token response.");
  const asBuyer = async (path: string, body?: object) =>
    (await api(path, body, { Authorization: "Bearer " + token })).data;
  check((await asBuyer("cart")).cart?.itemCount === 0, "Expected a fresh cart.");
  const { results } = await asBuyer("search", { ...filters, maxMinutes: 25 });
  check(results?.length === 1 && results[0]?.dishId === dishId, "Evaluation search failed.");
  await asBuyer("cart/items", { dishId });
  const { cart } = await asBuyer("cart");
  check(cart?.itemCount === 1 && cart.items?.[0]?.dishId === dishId && cart.totalPaise === 27200 &&
    Number.isSafeInteger(cart.version), "Cart did not persist the expected item.");
  const { preview } = await asBuyer("orders/preview", { cartVersion: cart.version });
  check(preview?.confirmationId && preview.confirmationsNeeded === 1 && preview.totalPaise === 27200 &&
    preview.etaMinutes === 20 && preview.items?.length === 1 && preview.items[0]?.dishId === dishId &&
    preview.items[0].quantity === 1, "Unexpected preview. Stopped before placement.");
  console.log("PASS Evaluation token, search, cart and preview for one ₹272 dosa");

  const approval = { confirmationId: preview.confirmationId, approved: true, idempotencyKey: randomUUID() };
  const first = await asBuyer("orders/place", approval);
  const id = first.order?.id;
  check(first.state === "placed" && typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id) &&
    first.order.totalPaise === 27200, "Unexpected order receipt.");
  const retry = await asBuyer("orders/place", approval);
  check(retry.replayed === true && retry.order?.id === id, "Retry did not return the same receipt.");
  const { order }: { order: TrackedOrder } = await asBuyer("orders/" + id);
  check(order?.id === id && order.totalPaise === 27200 && order.items?.[0]?.dishId === dishId &&
    order.timeline?.[0]?.status === "PLACED" && order.timeline[0].at === first.order.placedAt &&
    Number.isInteger(order.simulationSpeed) && order.simulationSpeed >= 1 && order.simulationSpeed <= 300, "Unexpected tracking details.");
  check((await asBuyer("cart")).cart?.itemCount === 0, "Cart still has items after checkout.");
  console.log("PASS Placement, same receipt on retry, tracking and empty cart at " + order.simulationSpeed + "×");
}

run().catch(error => {
  // Never print response bodies, secrets or fetch exceptions.
  console.error("FAIL", error instanceof CheckFailed ? error.message : "Unexpected response or script error.");
  process.exitCode = 1;
});
