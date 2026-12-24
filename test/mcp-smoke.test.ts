import assert from "node:assert/strict";
import test from "node:test";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  EVALUATION_PROFILE,
  REQUIRED_TOOL_NAMES,
  SmokeFailure,
  main,
  parseArgs,
  redactSecrets,
  resolveBaseUrl,
  resolveTimeout,
  runSmoke,
  validateSuppliedToken,
  validateToolList,
  type ListedTool,
  type SmokeClientFactory
} from "../scripts/mcp-smoke.ts";

const BASE = "https://smoke.example";
const TOKEN = "eval_" + "Q".repeat(43);
const SUPPLIED_TOKEN = "pat_" + "C".repeat(43);
const CONFIRMATION_ID = "ord_" + "B".repeat(43);
const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const PLACED_AT = "2026-12-24T16:00:00.000Z";
const EXPIRES_AT = "2026-12-24T16:10:00.000Z";
const CANCELLED_AT = "2026-12-24T16:01:00.000Z";

function fakeTools(): ListedTool[] {
  return REQUIRED_TOOL_NAMES.map(name => ({
    name,
    description: "Tool " + name,
    inputSchema: { type: "object", properties: {} },
    outputSchema: { type: "object", properties: {} }
  }));
}

function toolOk(structuredContent: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text: "ok" }], structuredContent };
}

function toolError(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

type FakeTimelineEvent = { status: string; at: string | null };
type FakeOrder = {
  id: string;
  restaurantId: string;
  restaurant: string;
  status: string;
  placedAt: string;
  etaMinutes: number;
  estimatedDeliveryAt: string | null;
  simulationSpeed: number;
  deliveryCity: string;
  canCancel: boolean;
  timeline: FakeTimelineEvent[];
  dishId: string;
  dishName: string;
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
  deliveryAddress: string;
};

type FakeTargetState = {
  evalTokenCalls: number;
  connectCalls: number;
  listCalls: number;
  closedCalls: number;
  restCalls: string[];
  toolCalls: { name: string; args: Record<string, unknown> }[];
  orders: FakeOrder[];
  cartVersion: number;
  cartFilled: boolean;
  placedKeys: Set<string>;
  failTokenRequest: boolean;
  failConnect: boolean;
  closeThrows: boolean;
  overrideTools?: ListedTool[];
};

function createTarget(options: Partial<FakeTargetState> = {}) {
  const state: FakeTargetState = {
    evalTokenCalls: 0,
    connectCalls: 0,
    listCalls: 0,
    closedCalls: 0,
    restCalls: [],
    toolCalls: [],
    orders: [],
    cartVersion: 0,
    cartFilled: false,
    placedKeys: new Set<string>(),
    failTokenRequest: false,
    failConnect: false,
    closeThrows: false,
    ...options
  };

  const privateHeaders = {
    "Cache-Control": "private, no-store",
    Vary: "Authorization, Origin"
  };

  function cartItems() {
    if (!state.cartFilled) return [];
    return [{
      dishId: "D0001",
      name: "Plain Dosa",
      kind: "veg",
      quantity: 1,
      unitRupees: "272.00",
      lineRupees: "272.00"
    }];
  }

  function mcpCart() {
    const items = cartItems();
    const filled = state.cartFilled;
    return {
      ok: true,
      currency: "INR",
      empty: !filled,
      version: state.cartVersion,
      restaurant: filled ? { restaurantId: "R001", name: "Test Kitchen" } : null,
      items,
      itemCount: items.length,
      totalRupees: filled ? "272.00" : "0.00",
      budgetRupees: EVALUATION_PROFILE.budget.toFixed(2),
      remainingRupees: filled ? "228.00" : "500.00",
      maxMinutes: filled ? 10 : null,
      diet: EVALUATION_PROFILE.diet,
      excludedAllergens: [...EVALUATION_PROFILE.allergens],
      etaMinutes: filled ? 10 : null,
      confirmationsNeeded: filled ? 1 : null,
      problem: null
    };
  }

  function restCart() {
    const items = cartItems();
    const filled = state.cartFilled;
    return {
      version: state.cartVersion,
      restaurant: filled ? { id: "R001", name: "Test Kitchen" } : null,
      items: items.map(item => ({
        dishId: item.dishId,
        name: item.name,
        kind: item.kind,
        quantity: item.quantity,
        unitPaise: 27200,
        linePaise: 27200
      })),
      itemCount: items.length,
      totalPaise: filled ? 27200 : 0,
      budgetPaise: 50000,
      remainingPaise: filled ? 22800 : 50000,
      maxMinutes: filled ? 10 : null,
      diet: EVALUATION_PROFILE.diet,
      allergens: [...EVALUATION_PROFILE.allergens],
      etaMinutes: filled ? 10 : null,
      confirmationsNeeded: filled ? 1 : null,
      problem: null
    };
  }

  function searchOutput() {
    return {
      ok: true,
      city: EVALUATION_PROFILE.city,
      currency: "INR",
      quantity: 1,
      totalRestaurants: 1,
      totalEligibleDishes: 1,
      returnedRestaurants: 1,
      returnedDishCount: 1,
      maxDishesPerResponse: 10,
      pagination: { offset: 0, limit: 3, nextOffset: null, hasMore: false },
      dishLimit: { dishesPerRestaurant: 3, requestedDishesPerRestaurant: 3, dishesTruncated: false },
      restaurants: [{
        restaurantId: "R001",
        name: "Test Kitchen",
        city: EVALUATION_PROFILE.city,
        cuisine: "South Indian",
        rating: 4.5,
        distanceKm: 3,
        etaMinutes: 10,
        eligibleDishCount: 1,
        returnedDishCount: 1,
        omittedDishCount: 0,
        dishes: [{
          dishId: "D0001",
          name: "Plain Dosa",
          kind: "veg",
          jainFriendly: true,
          spiceLevel: 1,
          priceRupees: "272.00",
          totalRupees: "272.00",
          etaMinutes: 10,
          declaredAllergens: []
        }]
      }]
    };
  }

  function menuOutput() {
    return {
      ok: true,
      restaurantId: "R001",
      name: "Test Kitchen",
      city: EVALUATION_PROFILE.city,
      cuisine: "South Indian",
      rating: 4.5,
      open: true,
      distanceKm: 3,
      menuSize: 1,
      eligibleDishCount: 1,
      returnedDishCount: 1,
      maxDishesPerResponse: 10,
      pagination: { offset: 0, limit: 10, nextOffset: null, hasMore: false },
      dishes: [{
        dishId: "D0001",
        name: "Plain Dosa",
        kind: "veg",
        jainFriendly: true,
        spiceLevel: 1,
        priceRupees: "272.00",
        prepMinutes: 8,
        etaMinutes: 10,
        declaredAllergens: []
      }]
    };
  }

  function previewOutput() {
    const cart = mcpCart();
    return {
      ok: true,
      currency: "INR",
      state: "preview",
      confirmationId: CONFIRMATION_ID,
      expiresAt: EXPIRES_AT,
      cartVersion: cart.version,
      restaurant: { restaurantId: "R001", name: "Test Kitchen" },
      items: cart.items,
      totalRupees: cart.totalRupees,
      etaMinutes: 10,
      confirmationsNeeded: 1,
      deliveryAddress: "Evaluation delivery address, Pune",
      deliveryCity: EVALUATION_PROFILE.city
    };
  }

  function trackedOutput(order: FakeOrder) {
    return {
      ok: true,
      currency: "INR",
      orderId: order.id,
      restaurant: { restaurantId: order.restaurantId, name: order.restaurant },
      items: [{
        dishId: order.dishId,
        name: order.dishName,
        quantity: order.quantity,
        unitRupees: "272.00",
        lineRupees: "272.00"
      }],
      totalRupees: "272.00",
      status: order.status,
      placedAt: order.placedAt,
      etaMinutes: order.etaMinutes,
      estimatedDeliveryAt: order.estimatedDeliveryAt,
      simulationSpeed: order.simulationSpeed,
      deliveryCity: order.deliveryCity,
      canCancel: order.canCancel,
      timeline: order.timeline.map(event => ({ ...event }))
    };
  }

  function placedOutput(order: FakeOrder, replayed: boolean) {
    return {
      ok: true,
      currency: "INR",
      state: "placed",
      replayed,
      order: {
        orderId: order.id,
        status: order.status,
        totalRupees: "272.00",
        etaMinutes: order.etaMinutes,
        placedAt: order.placedAt,
        deliveryCity: order.deliveryCity,
        deliveryAddress: order.deliveryAddress
      },
      secondApprovalId: null
    };
  }

  function restOrder(order: FakeOrder) {
    return {
      id: order.id,
      restaurantId: order.restaurantId,
      restaurant: order.restaurant,
      status: order.status,
      placedAt: order.placedAt,
      etaMinutes: order.etaMinutes,
      estimatedDeliveryAt: order.estimatedDeliveryAt,
      simulationSpeed: order.simulationSpeed,
      deliveryCity: order.deliveryCity,
      canCancel: order.canCancel,
      timeline: order.timeline.map(event => ({ ...event })),
      items: [{ dishId: order.dishId, dishName: order.dishName, quantity: order.quantity, unitPricePaise: order.unitPricePaise }],
      totalPaise: order.totalPaise,
      deliveryAddress: order.deliveryAddress
    };
  }

  function handleTool(name: string, args: Record<string, unknown>): CallToolResult {
    if (name === "search_restaurants") {
      if ("userId" in args) return toolError("Input validation error: Unrecognized key: userId");
      if (Array.isArray(args.extra) && args.extra.length > 100) {
        return toolError("Input validation error: Tool input has a maximum of 100 elements.");
      }
      return toolOk(searchOutput());
    }
    if (name === "get_menu") {
      if (typeof args.restaurantId !== "string" || args.restaurantId.length > 20) {
        return toolError("Input validation error: restaurantId is too long.");
      }
      return toolOk(menuOutput());
    }
    if (name === "add_to_cart") {
      state.cartFilled = true;
      state.cartVersion += 1;
      return toolOk(mcpCart());
    }
    if (name === "view_cart") return toolOk(mcpCart());
    if (name === "preview_order") return toolOk(previewOutput());
    if (name === "place_order") {
      if (args.approved !== true) return toolError("Input validation error: approved must be true.");
      if (args.confirmationId !== CONFIRMATION_ID) return toolError("Error [INVALID_PREVIEW]: Preview not found.");
      const key = args.idempotencyKey;
      if (typeof key !== "string") return toolError("Input validation error: idempotencyKey is required.");
      const existing = state.orders[0];
      if (state.placedKeys.has(key)) {
        assert.ok(existing);
        return toolOk(placedOutput(existing, true));
      }
      assert.ok(!existing, "unexpected duplicate placement");
      state.placedKeys.add(key);
      const order: FakeOrder = {
        id: ORDER_ID,
        restaurantId: "R001",
        restaurant: "Test Kitchen",
        status: "PLACED",
        placedAt: PLACED_AT,
        etaMinutes: 10,
        estimatedDeliveryAt: EXPIRES_AT,
        simulationSpeed: 10,
        deliveryCity: EVALUATION_PROFILE.city,
        canCancel: true,
        timeline: [
          { status: "PLACED", at: PLACED_AT },
          { status: "ACCEPTED", at: null },
          { status: "PREPARING", at: null },
          { status: "OUT_FOR_DELIVERY", at: null },
          { status: "DELIVERED", at: null }
        ],
        dishId: "D0001",
        dishName: "Plain Dosa",
        quantity: 1,
        unitPricePaise: 27200,
        totalPaise: 27200,
        deliveryAddress: "Evaluation delivery address, Pune"
      };
      state.orders.push(order);
      state.cartFilled = false;
      state.cartVersion += 1;
      return toolOk(placedOutput(order, false));
    }
    if (name === "track_order") {
      const order = state.orders.find(item => item.id === args.orderId);
      if (!order) return toolError("Error [ORDER_NOT_FOUND]: Order unavailable.");
      return toolOk(trackedOutput(order));
    }
    if (name === "cancel_order") {
      if (args.confirmed !== true) return toolError("Input validation error: confirmed must be true.");
      const order = state.orders.find(item => item.id === args.orderId);
      if (!order) return toolError("Error [ORDER_NOT_FOUND]: Order unavailable.");
      if (order.status === "CANCELLED") return toolOk(trackedOutput(order));
      if (!order.canCancel) return toolError("Error [TOO_LATE_TO_CANCEL]: Cancellation closed when preparation started.");
      order.status = "CANCELLED";
      order.canCancel = false;
      order.estimatedDeliveryAt = null;
      order.timeline = [
        { status: "PLACED", at: PLACED_AT },
        { status: "CANCELLED", at: CANCELLED_AT }
      ];
      return toolOk(trackedOutput(order));
    }
    return toolError("Error [UNKNOWN_TOOL]: Tool not found.");
  }

  function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...headers }
    });
  }

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? init.body : "";

    if (url.origin !== BASE) return jsonResponse({ error: { message: "unexpected target" } }, 500);

    if (url.pathname === "/api/eval/token") {
      state.evalTokenCalls += 1;
      if (state.failTokenRequest) return jsonResponse({ error: { message: "unavailable" } }, 503);
      return jsonResponse({ token: TOKEN });
    }
    if (url.pathname === "/api/cart") {
      state.restCalls.push("cart");
      return jsonResponse({ cart: restCart() });
    }
    if (url.pathname === "/api/orders" && method === "GET") {
      state.restCalls.push("orders");
      return jsonResponse({ orders: state.orders.map(restOrder), next: null });
    }
    if (url.pathname.startsWith("/api/orders/") && method === "GET") {
      state.restCalls.push("order");
      const id = url.pathname.slice("/api/orders/".length);
      const order = state.orders.find(item => item.id === id);
      return order ? jsonResponse({ order: restOrder(order) }) : jsonResponse({ error: { code: "ORDER_NOT_FOUND" } }, 404);
    }
    if (url.pathname === "/mcp") {
      const origin = headers.get("origin");
      if (origin !== null && origin !== BASE) {
        return jsonResponse({ jsonrpc: "2.0", error: { code: -32000, message: "Forbidden" }, id: null }, 403, privateHeaders);
      }
      const authorization = headers.get("authorization");
      if (authorization === null) {
        return jsonResponse({ error: { code: "INVALID_TOKEN", message: "Bearer token required." } }, 401, {
          ...privateHeaders, "WWW-Authenticate": "Bearer"
        });
      }
      if (authorization !== "Bearer " + TOKEN && authorization !== "Bearer " + SUPPLIED_TOKEN) {
        return jsonResponse({ error: { code: "INVALID_TOKEN", message: "Invalid bearer token." } }, 401, {
          ...privateHeaders, "WWW-Authenticate": 'Bearer error="invalid_token"'
        });
      }
      if (method !== "POST") {
        return jsonResponse({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }, 405, {
          ...privateHeaders, Allow: "POST"
        });
      }
      if (body.length > 64 * 1024) {
        return new Response("Payload Too Large", { status: 413, headers: privateHeaders });
      }
      if (body === "{not json") {
        return jsonResponse({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }, 400, privateHeaders);
      }
      return jsonResponse({ jsonrpc: "2.0", id: 1, result: {} }, 200, privateHeaders);
    }
    return jsonResponse({ error: { message: "not found" } }, 404);
  };

  const factory: SmokeClientFactory = (_url, token) => ({
    async initialize() {
      state.connectCalls += 1;
      if (state.failConnect) throw new Error("connect failed for " + token);
    },
    async listTools() {
      state.listCalls += 1;
      return { tools: state.overrideTools ?? fakeTools() };
    },
    async callTool(name, args) {
      state.toolCalls.push({ name, args: { ...args } });
      return handleTool(name, args);
    },
    async close() {
      state.closedCalls += 1;
      if (state.closeThrows) throw new Error("close failed");
    }
  });

  return { state, fetchImpl, factory };
}

test("smoke script arguments: non-ordering default and explicit full lifecycle opt-in", () => {
  assert.deepEqual(parseArgs([]), { fullLifecycle: false });
  assert.deepEqual(parseArgs(["--full-lifecycle"]), { fullLifecycle: true });
  assert.throws(() => parseArgs(["--force"]), SmokeFailure);
  assert.throws(() => parseArgs(["--full-lifecycle", "--full-lifecycle"]), SmokeFailure);
});

test("smoke script base URL validation accepts HTTPS and local HTTP origins only", () => {
  assert.equal(resolveBaseUrl("https://twiggy-genie-ebon.vercel.app/"), "https://twiggy-genie-ebon.vercel.app");
  assert.equal(resolveBaseUrl("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
  assert.equal(resolveBaseUrl("http://localhost:3000/"), "http://localhost:3000");
  for (const bad of [
    undefined,
    "",
    "http://twiggy-genie-ebon.vercel.app",
    "ftp://localhost:3000",
    "https://user:pass@twiggy-genie-ebon.vercel.app",
    "https://twiggy-genie-ebon.vercel.app/mcp",
    "https://twiggy-genie-ebon.vercel.app/?x=1"
  ]) {
    assert.throws(() => resolveBaseUrl(bad), SmokeFailure);
  }
});

test("smoke script timeout validation is bounded", () => {
  assert.equal(resolveTimeout(undefined), 15_000);
  assert.equal(resolveTimeout("30000"), 30_000);
  assert.equal(resolveTimeout(1000), 1000);
  assert.equal(resolveTimeout(120_000), 120_000);
  for (const bad of ["999", "120001", "abc", "1.5", -1]) {
    assert.throws(() => resolveTimeout(bad), SmokeFailure);
  }
});

test("supplied bearer token validation accepts pat_ and eval_ tokens only", () => {
  assert.doesNotThrow(() => validateSuppliedToken(TOKEN));
  assert.doesNotThrow(() => validateSuppliedToken(SUPPLIED_TOKEN));
  for (const bad of ["", "Bearer " + TOKEN, "web_" + "A".repeat(43), "eval_short", "eval_" + "A".repeat(44)]) {
    assert.throws(() => validateSuppliedToken(bad), SmokeFailure);
  }
});

test("tool-list validation requires exactly the eight tools with schemas", () => {
  assert.doesNotThrow(() => validateToolList(fakeTools()));
  assert.throws(() => validateToolList(fakeTools().slice(0, 7)), /exactly these eight tools/);
  assert.throws(() => validateToolList([...fakeTools(), {
    name: "rate_order",
    description: "Extra tool",
    inputSchema: { type: "object", properties: {} },
    outputSchema: { type: "object", properties: {} }
  }]), /exactly these eight tools/);
  const swapped = fakeTools();
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  assert.throws(() => validateToolList(swapped), /exactly these eight tools/);
  const missingOutput = fakeTools();
  delete missingOutput[0].outputSchema;
  assert.throws(() => validateToolList(missingOutput), /output schema/);
  const missingInputProps = fakeTools();
  missingInputProps[0].inputSchema = { type: "object" };
  assert.throws(() => validateToolList(missingInputProps), /input schema/);
  const missingDescription = fakeTools();
  missingDescription[0].description = " ";
  assert.throws(() => validateToolList(missingDescription), /description/);
});

test("credential redaction removes known secrets and token patterns", () => {
  const text = [
    "token=" + TOKEN,
    "supplied=" + SUPPLIED_TOKEN,
    "confirmation=" + CONFIRMATION_ID,
    "header Authorization: Bearer " + "Z".repeat(30),
    "custom=my-private-value"
  ].join(" ");
  const redacted = redactSecrets(text, [TOKEN, SUPPLIED_TOKEN, CONFIRMATION_ID, "my-private-value"]);
  assert.equal(redacted.includes(TOKEN), false);
  assert.equal(redacted.includes(SUPPLIED_TOKEN), false);
  assert.equal(redacted.includes(CONFIRMATION_ID), false);
  assert.equal(redacted.includes("Z".repeat(30)), false);
  assert.equal(redacted.includes("my-private-value"), false);
  assert.match(redacted, /\[redacted\]/);
});

test("default non-ordering run checks auth, schemas, search and menu without cart or order mutations", async () => {
  const target = createTarget();
  const logs: string[] = [];
  const result = await runSmoke({
    baseUrl: BASE,
    fullLifecycle: false,
    timeoutMs: 5000,
    fetch: target.fetchImpl,
    createClient: target.factory,
    newId: () => "test-idempotency-key-0001",
    log: line => logs.push(line)
  });
  assert.deepEqual(result, { mode: "non-ordering", cancelled: false });
  assert.equal(target.state.evalTokenCalls, 1);
  assert.equal(target.state.connectCalls, 1);
  assert.equal(target.state.listCalls, 1);
  assert.equal(target.state.closedCalls, 1);
  assert.equal(target.state.orders.length, 0);
  const names = target.state.toolCalls.map(call => call.name);
  assert.ok(names.includes("search_restaurants"));
  assert.ok(names.includes("get_menu"));
  for (const mutation of ["add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]) {
    assert.equal(names.includes(mutation), false, mutation + " must not run in non-ordering mode");
  }
  const text = logs.join("\n");
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(CONFIRMATION_ID), false);
  assert.equal(text.includes(ORDER_ID), false);
  assert.match(text, /Non-ordering smoke check complete/);
});

test("supplied MCP_SMOKE_TOKEN skips evaluation account creation and never appears in logs", async () => {
  const target = createTarget();
  const logs: string[] = [];
  const errors: string[] = [];
  const code = await main([], {
    BASE_URL: BASE,
    MCP_SMOKE_TOKEN: SUPPLIED_TOKEN,
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: target.fetchImpl,
    createClient: target.factory,
    log: line => logs.push(line),
    error: line => errors.push(line)
  });
  assert.equal(code, 0);
  assert.equal(target.state.evalTokenCalls, 0);
  assert.equal(target.state.closedCalls, 1);
  assert.equal(errors.length, 0);
  const text = logs.join("\n");
  assert.equal(text.includes(SUPPLIED_TOKEN), false);
  assert.match(text, /MCP_SMOKE_TOKEN/);
});

test("full lifecycle opt-in runs one simulated order, safe retry, cancellation and cleanup", async () => {
  const target = createTarget();
  const logs: string[] = [];
  const code = await main(["--full-lifecycle"], {
    BASE_URL: BASE,
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: target.fetchImpl,
    createClient: target.factory,
    newId: () => "test-idempotency-key-0001",
    log: line => logs.push(line)
  });
  assert.equal(code, 0);
  assert.equal(target.state.orders.length, 1);
  assert.equal(target.state.orders[0].status, "CANCELLED");
  assert.equal(target.state.orders[0].timeline.filter(event => event.status === "CANCELLED").length, 1);
  assert.equal(target.state.closedCalls, 1);
  const names = target.state.toolCalls.map(call => call.name);
  assert.equal(names.filter(name => name === "add_to_cart").length, 1);
  assert.equal(names.filter(name => name === "preview_order").length, 1);
  assert.equal(names.filter(name => name === "place_order").length, 3);
  assert.equal(names.filter(name => name === "cancel_order").length, 2);
  assert.ok(target.state.restCalls.includes("cart"));
  assert.ok(target.state.restCalls.includes("order"));
  assert.ok(target.state.restCalls.includes("orders"));
  const text = logs.join("\n");
  assert.equal(text.includes(TOKEN), false);
  assert.equal(text.includes(CONFIRMATION_ID), false);
  assert.equal(text.includes(ORDER_ID), false);
  assert.equal(text.includes("test-idempotency-key-0001"), false);
  assert.match(text, /Repeated cancellation returned the same order with one cancellation event/);
});

test("failures return exit code 1, redact credentials and still close the client", async () => {
  const target = createTarget();
  const logs: string[] = [];
  const errors: string[] = [];
  const code = await main([], {
    BASE_URL: BASE,
    MCP_SMOKE_TOKEN: SUPPLIED_TOKEN,
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: target.fetchImpl,
    createClient: target.factory,
    log: line => logs.push(line),
    error: line => errors.push(line)
  });
  assert.equal(code, 0);
  assert.equal(target.state.closedCalls, 1);

  const failed = createTarget({ failConnect: true });
  const failedErrors: string[] = [];
  const failedCode = await main([], {
    BASE_URL: BASE,
    MCP_SMOKE_TOKEN: TOKEN,
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: failed.fetchImpl,
    createClient: failed.factory,
    log: () => {},
    error: line => failedErrors.push(line)
  });
  assert.equal(failedCode, 1);
  assert.equal(failed.state.closedCalls, 1);
  assert.match(failedErrors.join("\n"), /^FAIL MCP initialization failed\./);
  assert.equal(failedErrors.join("\n").includes(TOKEN), false);

  const badToken = createTarget();
  const badErrors: string[] = [];
  const badCode = await main([], {
    BASE_URL: BASE,
    MCP_SMOKE_TOKEN: "not-a-valid-token",
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: badToken.fetchImpl,
    createClient: badToken.factory,
    log: () => {},
    error: line => badErrors.push(line)
  });
  assert.equal(badCode, 1);
  assert.equal(badToken.state.evalTokenCalls + badToken.state.connectCalls, 0);
  assert.equal(badErrors.join("\n").includes("not-a-valid-token"), false);

  const tokenFailure = createTarget({ failTokenRequest: true });
  const tokenErrors: string[] = [];
  const tokenCode = await main([], {
    BASE_URL: BASE,
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: tokenFailure.fetchImpl,
    createClient: tokenFailure.factory,
    log: () => {},
    error: line => tokenErrors.push(line)
  });
  assert.equal(tokenCode, 1);
  assert.equal(tokenFailure.state.connectCalls, 0);
  assert.equal(tokenFailure.state.closedCalls, 0);
  assert.match(tokenErrors.join("\n"), /Evaluation token request returned HTTP 503\./);
});

test("unexpected tool list and throwing client cleanup fail safely", async () => {
  const wrongTools = createTarget({ overrideTools: fakeTools().slice(0, 7) });
  const logs: string[] = [];
  const errors: string[] = [];
  const wrongCode = await main([], {
    BASE_URL: BASE,
    MCP_SMOKE_TIMEOUT_MS: "5000"
  }, {
    fetch: wrongTools.fetchImpl,
    createClient: wrongTools.factory,
    log: line => logs.push(line),
    error: line => errors.push(line)
  });
  assert.equal(wrongCode, 1);
  assert.equal(wrongTools.state.closedCalls, 1);
  assert.match(errors.join("\n"), /exactly these eight tools/);

  const throwingClose = createTarget({ closeThrows: true });
  const result = await runSmoke({
    baseUrl: BASE,
    fullLifecycle: false,
    timeoutMs: 5000,
    fetch: throwingClose.fetchImpl,
    createClient: throwingClose.factory
  });
  assert.deepEqual(result, { mode: "non-ordering", cancelled: false });
  assert.equal(throwingClose.state.closedCalls, 1);
});
