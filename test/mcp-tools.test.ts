import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { getMenu, searchRestaurants } from "../src/lib/restaurants.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  cancelOrderOutputSchema,
  cartOutputSchema,
  formatRupees,
  getMenuInputSchema,
  getMenuOutputSchema,
  MAX_DISHES_PER_RESPONSE,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  searchRestaurantsOutputSchema,
  trackOrderInputSchema,
  trackOrderOutputSchema,
  viewCartInputSchema,
  type McpCatalogueServices
} from "../src/mcp/tools.ts";
import type { AccountStore } from "../src/auth/store.ts";
import {
  catalogueServices,
  createMemoryStore,
  issueEvalToken,
  servicesFor,
  signupPersonalToken,
  testOrigin
} from "./mcp-fixture.ts";

const mcpUrl = new URL(testOrigin + "/mcp");
const services = catalogueServices();

type SearchOutput = ReturnType<typeof searchRestaurantsOutputSchema.parse>;
type MenuOutput = ReturnType<typeof getMenuOutputSchema.parse>;
type ToolResult = CallToolResult;

async function connectClient(store: AccountStore, token: string, catalogue: McpCatalogueServices = services) {
  const client = new Client({ name: "mcp-tools-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { authorization: "Bearer " + token } },
    fetch: async (input, init) => {
      const request = new Request(input, init);
      return handleMcpRequest(request, store, servicesFor(store, catalogue));
    }
  });
  await client.connect(transport);
  return { client, transport };
}

async function withClient<T>(
  store: AccountStore,
  token: string,
  run: (client: Client) => Promise<T>,
  catalogue: McpCatalogueServices = services
) {
  const { client, transport } = await connectClient(store, token, catalogue);
  try {
    return await run(client);
  } finally {
    await transport.close();
    await client.close();
  }
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  // Cache tool output schemas on the client so structuredContent is validated too.
  await client.listTools();
  return (await client.callTool({ name, arguments: args })) as ToolResult;
}

function textOf(result: ToolResult) {
  const first = result.content[0];
  assert.ok(first && first.type === "text", "expected a text content block");
  return first.text;
}

function expectSearch(result: ToolResult): SearchOutput {
  assert.notEqual(result.isError, true, "search_restaurants must succeed: " + textOf(result));
  return searchRestaurantsOutputSchema.parse(result.structuredContent);
}

function expectMenu(result: ToolResult): MenuOutput {
  assert.notEqual(result.isError, true, "get_menu must succeed: " + textOf(result));
  return getMenuOutputSchema.parse(result.structuredContent);
}

function expectFailure(result: ToolResult, code: string) {
  assert.equal(result.isError, true);
  const text = textOf(result);
  assert.match(text, new RegExp(code));
  assert.equal(result.structuredContent, undefined);
  return text;
}

function dishIds(output: SearchOutput) {
  return output.restaurants.flatMap(shop => shop.dishes.map(dish => dish.dishId));
}

function restaurantIds(output: SearchOutput) {
  return output.restaurants.map(shop => shop.restaurantId);
}

async function bengaluruUser(store: AccountStore) {
  return signupPersonalToken(store, "aarav@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300
  });
}

async function puneUser(store: AccountStore) {
  return signupPersonalToken(store, "meera@example.test", {
    city: "Pune", diet: "jain", allergens: ["dairy"], budget: 500
  });
}

test("tools/list exposes exactly the eight mandatory tools with strict schemas", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);

  await withClient(store, token, async client => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), [
      "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
      "track_order", "cancel_order"
    ]);
    for (const tool of tools) {
      assert.ok(tool.description && tool.description.length > 40);
      const readOnly = ["search_restaurants", "get_menu", "view_cart"].includes(tool.name);
      assert.equal(tool.annotations?.readOnlyHint, readOnly, tool.name);
      const destructive = ["place_order", "cancel_order"].includes(tool.name);
      assert.equal(tool.annotations?.destructiveHint, destructive, tool.name);
      assert.equal(tool.annotations?.idempotentHint, !["add_to_cart", "preview_order"].includes(tool.name), tool.name);
      assert.equal(tool.annotations?.openWorldHint, false, tool.name);
      assert.ok(tool.outputSchema, "output schema must be declared");
      const inputSchema = tool.inputSchema;
      assert.equal(inputSchema.type, "object");
      assert.equal(inputSchema.additionalProperties, false);
      assert.ok(!("userId" in (inputSchema.properties ?? {})));
      assert.ok(!("accountId" in (inputSchema.properties ?? {})));
    }

    const search = tools.find(tool => tool.name === "search_restaurants")!;
    const searchProps = search.inputSchema.properties ?? {};
    for (const key of [
      "city", "cuisine", "dishName", "minRating", "minSpice", "maxMinutes", "quantity",
      "vegOnly", "diet", "allergens", "budgetRupees", "budgetMode", "limit", "offset",
      "dishesPerRestaurant"
    ]) {
      assert.ok(key in searchProps, "missing search input property " + key);
    }
    assert.deepEqual(Object.keys(searchProps).sort(), [
      "allergens", "budgetMode", "budgetRupees", "city", "cuisine", "diet", "dishName",
      "dishesPerRestaurant", "limit", "maxMinutes", "minRating", "minSpice", "offset",
      "quantity", "vegOnly"
    ]);
    assert.deepEqual(searchProps.budgetMode && (searchProps.budgetMode as { enum?: string[] }).enum, ["under", "upTo"]);
    assert.deepEqual(searchProps.diet && (searchProps.diet as { enum?: string[] }).enum, ["veg", "jain", "eggetarian", "nonveg"]);
    assert.ok(!search.inputSchema.required || !search.inputSchema.required.includes("userId"));

    const menu = tools.find(tool => tool.name === "get_menu")!;
    const menuProps = menu.inputSchema.properties ?? {};
    assert.deepEqual(Object.keys(menuProps).sort(), ["limit", "offset", "restaurantId"]);
    assert.deepEqual(menu.inputSchema.required, ["restaurantId"]);
    const menuOutput = menu.outputSchema as { properties?: Record<string, unknown>; required?: string[] };
    assert.ok(menuOutput.properties && "dishes" in menuOutput.properties && "pagination" in menuOutput.properties);
    assert.ok(menuOutput.required?.includes("eligibleDishCount"));

    const add = tools.find(tool => tool.name === "add_to_cart")!;
    const addProps = add.inputSchema.properties ?? {};
    assert.deepEqual(Object.keys(addProps).sort(), [
      "allergens", "budgetMode", "budgetRupees", "diet", "dishId", "maxMinutes", "quantity"
    ]);
    assert.deepEqual(add.inputSchema.required, ["dishId"]);
    assert.match(add.description ?? "", /not idempotent/i);
    const addOutput = add.outputSchema as { properties?: Record<string, unknown>; required?: string[] };
    assert.ok(addOutput.properties && "items" in addOutput.properties && "totalRupees" in addOutput.properties);
    assert.ok(addOutput.required?.includes("remainingRupees"));

    const view = tools.find(tool => tool.name === "view_cart")!;
    assert.deepEqual(view.inputSchema.properties ?? {}, {});
    assert.equal(view.inputSchema.additionalProperties, false);
    const viewOutput = view.outputSchema as { properties?: Record<string, unknown> };
    assert.ok(viewOutput.properties && "empty" in viewOutput.properties && "problem" in viewOutput.properties);

    const preview = tools.find(tool => tool.name === "preview_order")!;
    assert.deepEqual(Object.keys(preview.inputSchema.properties ?? {}), ["cartVersion"]);
    assert.equal(preview.inputSchema.additionalProperties, false);
    assert.equal(preview.annotations?.readOnlyHint, false);
    assert.equal(preview.annotations?.idempotentHint, false);
    assert.match(preview.description ?? "", /not read-only/i);
    const previewOutput = preview.outputSchema as { properties?: Record<string, unknown> };
    assert.ok(previewOutput.properties && "confirmationId" in previewOutput.properties);
    assert.ok("expiresAt" in previewOutput.properties && "confirmationsNeeded" in previewOutput.properties);

    const place = tools.find(tool => tool.name === "place_order")!;
    assert.deepEqual(Object.keys(place.inputSchema.properties ?? {}).sort(), [
      "approved", "confirmationId", "idempotencyKey", "secondApprovalId"
    ]);
    assert.deepEqual([...(place.inputSchema.required ?? [])].sort(), [
      "approved", "confirmationId", "idempotencyKey"
    ]);
    assert.equal(place.annotations?.readOnlyHint, false);
    assert.equal(place.annotations?.destructiveHint, true);
    assert.equal(place.annotations?.idempotentHint, true);
    assert.match(place.description ?? "", /explicit user approval/i);
    const placeOutput = place.outputSchema as { properties?: Record<string, unknown> };
    for (const key of ["state", "replayed", "order", "secondApprovalId"]) {
      assert.ok(key in (placeOutput.properties ?? {}), "missing place output property " + key);
    }

    const track = tools.find(tool => tool.name === "track_order")!;
    assert.deepEqual(Object.keys(track.inputSchema.properties ?? {}), ["orderId"]);
    assert.deepEqual(track.inputSchema.required, ["orderId"]);
    assert.equal(track.inputSchema.additionalProperties, false);
    assert.equal(track.annotations?.readOnlyHint, false);
    assert.equal(track.annotations?.destructiveHint, false);
    assert.equal(track.annotations?.idempotentHint, true);
    assert.match(track.description ?? "", /not read-only/i);
    assert.match(track.description ?? "", /persists those status and timeline changes/i);
    const trackOutput = track.outputSchema as { properties?: Record<string, unknown> };
    for (const key of [
      "orderId", "restaurant", "items", "totalRupees", "status", "placedAt", "etaMinutes",
      "estimatedDeliveryAt", "deliveryCity", "canCancel", "timeline"
    ]) {
      assert.ok(key in (trackOutput.properties ?? {}), "missing track output property " + key);
    }

    const cancel = tools.find(tool => tool.name === "cancel_order")!;
    assert.deepEqual(Object.keys(cancel.inputSchema.properties ?? {}).sort(), ["confirmed", "orderId"]);
    assert.deepEqual([...(cancel.inputSchema.required ?? [])].sort(), ["confirmed", "orderId"]);
    assert.equal(cancel.inputSchema.additionalProperties, false);
    assert.equal(cancel.annotations?.readOnlyHint, false);
    assert.equal(cancel.annotations?.destructiveHint, true);
    assert.equal(cancel.annotations?.idempotentHint, true);
    assert.match(cancel.description ?? "", /explicitly asks to cancel this specific order/i);
    assert.match(cancel.description ?? "", /permanent/i);
    const cancelOutput = cancel.outputSchema as { properties?: Record<string, unknown> };
    for (const key of ["orderId", "status", "canCancel", "timeline"]) {
      assert.ok(key in (cancelOutput.properties ?? {}), "missing cancel output property " + key);
    }

    // Only the eight mandatory tools exist; any other tool name is not found.
    const unknown = (await client.callTool({ name: "rate_order", arguments: {} })) as ToolResult;
    assert.equal(unknown.isError, true);
    assert.match(textOf(unknown), /not found/i);
  });

  // Zod schemas reject unknown keys directly as well.
  assert.equal(searchRestaurantsInputSchema.safeParse({ userId: "x" }).success, false);
  assert.equal(getMenuInputSchema.safeParse({ restaurantId: "R001", userId: "x" }).success, false);
  assert.equal(getMenuInputSchema.safeParse({ restaurantId: "R001" }).success, true);
  assert.equal(addToCartInputSchema.safeParse({ dishId: "D0001", userId: "x" }).success, false);
  assert.equal(viewCartInputSchema.safeParse({ userId: "x" }).success, false);
  assert.equal(viewCartInputSchema.safeParse({}).success, true);
  assert.equal(cartOutputSchema.safeParse({}).success, false);
  assert.equal(previewOrderInputSchema.safeParse({}).success, true);
  assert.equal(previewOrderInputSchema.safeParse({ cartVersion: 1 }).success, true);
  assert.equal(previewOrderInputSchema.safeParse({ cartVersion: 1, userId: "x" }).success, false);
  assert.equal(previewOrderInputSchema.safeParse({ cartVersion: -1 }).success, false);
  assert.equal(placeOrderInputSchema.safeParse({
    confirmationId: "ord_x", approved: true, idempotencyKey: "abcdefgh"
  }).success, true);
  assert.equal(placeOrderInputSchema.safeParse({
    confirmationId: "ord_x", approved: false, idempotencyKey: "abcdefgh"
  }).success, false);
  assert.equal(placeOrderInputSchema.safeParse({
    confirmationId: "ord_x", idempotencyKey: "abcdefgh"
  }).success, false);
  assert.equal(placeOrderInputSchema.safeParse({
    confirmationId: "ord_x", approved: true, idempotencyKey: "abcdefgh", userId: "x"
  }).success, false);
  const orderId = "01234567-89ab-4cde-8fab-0123456789ab";
  assert.equal(trackOrderInputSchema.safeParse({ orderId }).success, true);
  assert.equal(trackOrderInputSchema.safeParse({}).success, false);
  assert.equal(trackOrderInputSchema.safeParse({ orderId, userId: "x" }).success, false);
  assert.equal(trackOrderInputSchema.safeParse({ orderId, accountId: "x" }).success, false);
  assert.equal(trackOrderInputSchema.safeParse({ orderId, status: "DELIVERED" }).success, false);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId, confirmed: true }).success, true);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId }).success, false);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId, confirmed: false }).success, false);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId, confirmed: "true" }).success, false);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId, confirmed: true, userId: "x" }).success, false);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId, confirmed: true, status: "CANCELLED" }).success, false);
  assert.equal(cancelOrderInputSchema.safeParse({ orderId, confirmed: true, pricePaise: 1 }).success, false);
  assert.equal(trackOrderOutputSchema.safeParse({}).success, false);
  assert.equal(cancelOrderOutputSchema.safeParse({}).success, false);
});

test("search_restaurants returns saved-profile results with exact rupee prices and full counts", async () => {
  const { store } = createMemoryStore();
  const { pat } = await bengaluruUser(store);

  await withClient(store, pat, async client => {
    const result = await call(client, "search_restaurants", {});
    const output = expectSearch(result);
    assert.equal(output.ok, true);
    assert.equal(output.city, "Bengaluru");
    assert.equal(output.currency, "INR");
    assert.equal(output.quantity, 1);
    assert.equal(output.totalRestaurants, 3);
    assert.equal(output.totalEligibleDishes, 11);
    assert.equal(output.returnedRestaurants, 3);
    assert.equal(output.returnedDishCount, 6);
    assert.equal(output.maxDishesPerResponse, 10);
    assert.deepEqual(output.pagination, { offset: 0, limit: 3, nextOffset: null, hasMore: false });
    assert.deepEqual(output.dishLimit, {
      dishesPerRestaurant: 3, requestedDishesPerRestaurant: 3, dishesTruncated: false
    });
    assert.deepEqual(restaurantIds(output), ["R005", "R001", "R002"]);

    const dosa = output.restaurants.find(shop => shop.restaurantId === "R001")!;
    assert.equal(dosa.name, "Dosa Corner");
    assert.equal(dosa.city, "Bengaluru");
    assert.equal(dosa.cuisine, "South Indian");
    assert.equal(dosa.rating, 4.5);
    assert.equal(dosa.distanceKm, 0);
    assert.equal(dosa.etaMinutes, 6);
    assert.equal(dosa.eligibleDishCount, 8);
    assert.equal(dosa.returnedDishCount, 3);
    assert.equal(dosa.omittedDishCount, 5);
    assert.deepEqual(dosa.dishes.map(dish => dish.dishId), ["D0005", "D0017", "D0020"]);
    assert.deepEqual(dosa.dishes[0], {
      dishId: "D0005",
      name: "Jain Idli",
      kind: "veg",
      jainFriendly: true,
      spiceLevel: 0,
      priceRupees: "150.00",
      totalRupees: "150.00",
      etaMinutes: 6,
      declaredAllergens: []
    });

    const pasta = output.restaurants.find(shop => shop.restaurantId === "R002")!;
    assert.equal(pasta.distanceKm, 0.6);
    assert.deepEqual(pasta.dishes[0], {
      dishId: "D0008",
      name: "Veg Pasta",
      kind: "veg",
      jainFriendly: false,
      spiceLevel: 1,
      priceRupees: "300.00",
      totalRupees: "300.00",
      etaMinutes: 17,
      declaredAllergens: ["gluten"]
    });

    for (const shop of output.restaurants) {
      for (const dish of shop.dishes) {
        assert.equal(typeof dish.priceRupees, "string");
        assert.equal(typeof dish.totalRupees, "string");
        assert.ok(!("pricePaise" in dish));
        assert.ok(!("totalPaise" in dish));
      }
    }

    const text = textOf(result);
    assert.match(text, /Found 3 eligible restaurants and 11 eligible dishes in Bengaluru/);
    assert.match(text, /Jain Idli/);
    assert.match(text, /Dosa Corner \(R001\)/);
    assert.match(text, /Veg Pasta \(D0008\): ₹300\.00/);
    assert.match(textOf(await call(client, "search_restaurants", { dishName: "Masala Dosa" })), /₹272\.00/);
  });
});

test("strict under and inclusive upTo keep exact ₹300 boundaries and cannot exceed the saved budget", async () => {
  const { store } = createMemoryStore();
  const { pat } = await bengaluruUser(store);

  await withClient(store, pat, async client => {
    const under = expectSearch(await call(client, "search_restaurants", {
      budgetRupees: 300, budgetMode: "under"
    }));
    assert.equal(under.totalRestaurants, 2);
    assert.equal(under.totalEligibleDishes, 10);
    assert.ok(!dishIds(under).includes("D0008")); // exactly ₹300 is not under ₹300
    assert.ok(!restaurantIds(under).includes("R002"));

    const upTo = expectSearch(await call(client, "search_restaurants", {
      budgetRupees: "300.00", budgetMode: "upTo"
    }));
    assert.equal(upTo.totalRestaurants, 3);
    assert.equal(upTo.totalEligibleDishes, 11);
    assert.ok(dishIds(upTo).includes("D0008"));

    const defaultMode = expectSearch(await call(client, "search_restaurants", { budgetRupees: 300 }));
    assert.equal(defaultMode.totalEligibleDishes, 10); // supplied budget defaults to strict under
    assert.ok(!dishIds(defaultMode).includes("D0008"));

    // A wider request still respects the saved ₹300 cap: ₹300 is allowed, ₹300.01 and ₹320 are not.
    const capped = expectSearch(await call(client, "search_restaurants", {
      budgetRupees: 1000, budgetMode: "upTo", limit: 10, dishesPerRestaurant: 1
    }));
    assert.equal(capped.totalEligibleDishes, 11);
    assert.ok(!dishIds(capped).includes("D0013")); // ₹300.01
    assert.ok(!dishIds(capped).includes("D0002")); // ₹320.00
    assert.ok(dishIds(capped).includes("D0008")); // ₹300.00
  });

  // Quantity multiplies the total at the MCP boundary but keeps the unit price exact.
  const evalToken = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: [], budget: 1000
  });
  await withClient(store, evalToken, async client => {
    const result = expectSearch(await call(client, "search_restaurants", {
      quantity: 2, dishName: "Masala Dosa", limit: 10, dishesPerRestaurant: 1
    }));
    assert.equal(result.quantity, 2);
    const dish = result.restaurants.flatMap(shop => shop.dishes).find(item => item.dishId === "D0001")!;
    assert.equal(dish.priceRupees, "272.00");
    assert.equal(dish.totalRupees, "544.00");
    assert.match(textOf(await call(client, "search_restaurants", {
      quantity: 2, dishName: "Masala Dosa"
    })), /total ₹544\.00 for 2/);
  });
});

test("saved diet, allergens, budget and delivery limits cannot be broadened through search or menu", async () => {
  const { store } = createMemoryStore();
  const { pat } = await bengaluruUser(store);

  await withClient(store, pat, async client => {
    const attempt = expectSearch(await call(client, "search_restaurants", {
      diet: "nonveg",
      allergens: [],
      vegOnly: false,
      budgetRupees: 1000,
      budgetMode: "upTo",
      maxMinutes: 60,
      limit: 10,
      dishesPerRestaurant: 1
    }));
    assert.equal(attempt.city, "Bengaluru");
    assert.equal(attempt.totalEligibleDishes, 11);
    const ids = dishIds(attempt);
    assert.ok(!ids.includes("D0003")); // egg
    assert.ok(!ids.includes("D0004")); // meat
    assert.ok(!ids.includes("D0006")); // peanut
    assert.ok(!ids.includes("D0023")); // meat
    assert.ok(!restaurantIds(attempt).includes("R006"));
    assert.ok(!ids.includes("D0013")); // ₹300.01 over the saved budget
    assert.ok(!ids.includes("D0002")); // ₹320.00 over the saved budget

    // menu browsing applies saved diet and declared allergen exclusions, never budget or ETA
    const menu = expectMenu(await call(client, "get_menu", { restaurantId: "R001" }));
    assert.equal(menu.menuSize, 14);
    assert.equal(menu.eligibleDishCount, 10);
    assert.equal(menu.returnedDishCount, 10);
    assert.equal(menu.pagination.hasMore, false);
    const menuIds = menu.dishes.map(dish => dish.dishId);
    for (const excluded of ["D0003", "D0004", "D0006", "D0007"]) {
      assert.ok(!menuIds.includes(excluded), "excluded dish " + excluded);
    }
    const paneer = menu.dishes.find(dish => dish.dishId === "D0002")!;
    assert.equal(paneer.priceRupees, "320.00");
    assert.deepEqual(paneer.declaredAllergens, ["dairy"]);
    assert.ok(menu.dishes.some(dish => dish.dishId === "D0001" && dish.priceRupees === "272.00"));
    assert.match(textOf(await call(client, "get_menu", { restaurantId: "R001" })), /does not guarantee checkout/i);
  });
});

test("input validation rejects unknown fields, bypass fields, wrong types and out-of-range values", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);

  await withClient(store, token, async client => {
    await client.listTools();
    const rejected: [string, Record<string, unknown>][] = [
      ["search_restaurants", { userId: "other-user" }],
      ["search_restaurants", { accountId: "other-user" }],
      ["search_restaurants", { accessToken: "pat_fake" }],
      ["search_restaurants", { savedProfile: { diet: "nonveg" } }],
      ["search_restaurants", { diet: "nonveg", userId: "other-user" }],
      ["search_restaurants", { quantity: 0 }],
      ["search_restaurants", { quantity: 101 }],
      ["search_restaurants", { quantity: "2" }],
      ["search_restaurants", { minRating: 5.1 }],
      ["search_restaurants", { minSpice: 6 }],
      ["search_restaurants", { maxMinutes: -1 }],
      ["search_restaurants", { maxMinutes: 1441 }],
      ["search_restaurants", { limit: 11 }],
      ["search_restaurants", { limit: 0 }],
      ["search_restaurants", { offset: -1 }],
      ["search_restaurants", { offset: 1001 }],
      ["search_restaurants", { dishesPerRestaurant: 11 }],
      ["search_restaurants", { dishesPerRestaurant: 0 }],
      ["search_restaurants", { budgetMode: "over" }],
      ["search_restaurants", { budgetRupees: "300.001" }],
      ["search_restaurants", { budgetRupees: -1 }],
      ["search_restaurants", { allergens: ["nuts"] }],
      ["search_restaurants", { allergens: "peanut" }],
      ["search_restaurants", { diet: "seafood" }],
      ["search_restaurants", { city: "Atlantis" }],
      ["search_restaurants", { cuisine: 5 }],
      ["search_restaurants", { vegOnly: "yes" }],
      ["get_menu", { restaurantId: 123 }],
      ["get_menu", { restaurantId: "R001", userId: "other-user" }],
      ["get_menu", { restaurantId: "R001", allergens: [] }],
      ["get_menu", { restaurantId: "R001", limit: 11 }],
      ["get_menu", { restaurantId: "R001", offset: -1 }]
    ];
    for (const [name, args] of rejected) {
      const result = (await client.callTool({ name, arguments: args })) as ToolResult;
      assert.equal(result.isError, true, name + " " + JSON.stringify(args));
      assert.match(textOf(result), /Input validation error/i, name + " " + JSON.stringify(args));
      assert.equal(result.structuredContent, undefined);
    }
  });
});

test("service errors are safe structured tool errors and empty results stay successful", async () => {
  const { store } = createMemoryStore();
  const { pat } = await bengaluruUser(store);
  const pune = await puneUser(store);

  await withClient(store, pat, async client => {
    const invalid = expectFailure(await call(client, "get_menu", { restaurantId: "D0001" }), "INVALID_INPUT");
    assert.match(invalid, /restaurantId/);
    assert.match(expectFailure(await call(client, "get_menu", { restaurantId: "r001" }), "INVALID_INPUT"), /restaurantId/);
    assert.match(expectFailure(await call(client, "get_menu", { restaurantId: "" }), "INVALID_INPUT"), /restaurantId/);
    assert.match(
      expectFailure(await call(client, "get_menu", { restaurantId: "R999" }), "RESTAURANT_NOT_FOUND"),
      /could not find/i
    );
    assert.match(
      expectFailure(await call(client, "get_menu", { restaurantId: "R003" }), "RESTAURANT_CLOSED"),
      /closed/i
    );
    assert.match(
      expectFailure(await call(client, "get_menu", { restaurantId: "R004" }), "CITY_MISMATCH"),
      /delivery city/i
    );
    assert.equal(
      expectFailure(await call(client, "search_restaurants", { city: "Pune" }), "CITY_MISMATCH").includes("Profile"),
      true
    );

    // Empty matches are successful results, not errors.
    const emptySearchResult = await call(client, "search_restaurants", { dishName: "not-a-real-dish" });
    assert.notEqual(emptySearchResult.isError, true);
    const emptySearch = expectSearch(emptySearchResult);
    assert.deepEqual(emptySearch.restaurants, []);
    assert.equal(emptySearch.totalRestaurants, 0);
    assert.equal(emptySearch.totalEligibleDishes, 0);
    assert.equal(emptySearch.returnedDishCount, 0);
    assert.equal(emptySearch.pagination.hasMore, false);
    assert.equal(emptySearch.pagination.nextOffset, null);
    assert.match(textOf(emptySearchResult), /No eligible restaurants found in Bengaluru/);

    const emptyMenuResult = await call(client, "get_menu", { restaurantId: "R006" });
    assert.notEqual(emptyMenuResult.isError, true);
    const emptyMenu = expectMenu(emptyMenuResult);
    assert.equal(emptyMenu.open, true);
    assert.equal(emptyMenu.menuSize, 1);
    assert.equal(emptyMenu.eligibleDishCount, 0);
    assert.equal(emptyMenu.returnedDishCount, 0);
    assert.deepEqual(emptyMenu.dishes, []);
    assert.match(textOf(emptyMenuResult), /No eligible dishes/);
  });

  await withClient(store, pune.pat, async client => {
    assert.match(
      expectFailure(await call(client, "get_menu", { restaurantId: "R001" }), "CITY_MISMATCH"),
      /delivery city/i
    );
  });
});

test("personal and evaluation tokens each see only their own saved profile", async () => {
  const { store } = createMemoryStore();
  const aarav = await bengaluruUser(store);
  const meera = await puneUser(store);
  const evalToken = await issueEvalToken(store, {
    city: "Pune", diet: "veg", allergens: ["peanut"], budget: 400
  });

  await withClient(store, aarav.pat, async client => {
    const result = expectSearch(await call(client, "search_restaurants", {}));
    assert.equal(result.city, "Bengaluru");
    assert.ok(restaurantIds(result).includes("R001"));
    assert.ok(!restaurantIds(result).includes("R004"));
  });

  await withClient(store, meera.pat, async client => {
    const result = expectSearch(await call(client, "search_restaurants", {}));
    assert.equal(result.city, "Pune");
    assert.deepEqual(restaurantIds(result), ["R004"]);
    assert.equal(result.totalEligibleDishes, 1);
    assert.deepEqual(dishIds(result), ["D0011"]);
    const dish = result.restaurants[0].dishes[0];
    assert.equal(dish.priceRupees, "220.00");
    assert.deepEqual(dish.declaredAllergens, []);

    const menu = expectMenu(await call(client, "get_menu", { restaurantId: "R004" }));
    assert.equal(menu.menuSize, 2);
    assert.equal(menu.eligibleDishCount, 1);
    assert.deepEqual(menu.dishes.map(item => item.dishId), ["D0011"]);
  });

  await withClient(store, evalToken, async client => {
    const result = expectSearch(await call(client, "search_restaurants", {}));
    assert.equal(result.city, "Pune");
    assert.equal(result.totalRestaurants, 1); // Pune only has R004 in this fixture
    const menu = expectMenu(await call(client, "get_menu", { restaurantId: "R004" }));
    assert.equal(menu.menuSize, 2);
    // Evaluation profile is vegetarian and excludes peanut; R004 has no peanut dish.
    assert.equal(menu.eligibleDishCount, 2);
  });

  // Unauthenticated tool calls fail at the HTTP authentication boundary.
  assert.equal((await handleMcpRequest(new Request(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_restaurants", arguments: {} } })
  }), store, servicesFor(store))).status, 401);

  const unauthClient = new Client({ name: "unauth", version: "1.0.0" });
  const unauthTransport = new StreamableHTTPClientTransport(mcpUrl, {
    fetch: (input, init) => handleMcpRequest(new Request(input, init), store, servicesFor(store))
  });
  await assert.rejects(
    () => unauthClient.connect(unauthTransport),
    err => err instanceof StreamableHTTPError && err.code === 401
  );
  await unauthTransport.close();
});

test("responses never exceed 10 dishes and keep exact pagination and eligible counts", async () => {
  const { store } = createMemoryStore();
  const vegToken = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: [], budget: 1000
  });

  await withClient(store, vegToken, async client => {
    // Default search returns at most 3 per restaurant (9 total max).
    const defaults = expectSearch(await call(client, "search_restaurants", {}));
    assert.equal(defaults.totalRestaurants, 3);
    assert.equal(defaults.totalEligibleDishes, 15);
    assert.equal(defaults.returnedDishCount, 7); // R005 has 2, R001 shows 3, R002 has 2
    assert.ok(defaults.restaurants.every(shop => shop.dishes.length <= 3));

    // One restaurant with 11 eligible dishes returns exactly 10 and reports the omission.
    const oneRestaurant = expectSearch(await call(client, "search_restaurants", {
      offset: 1, limit: 1, dishesPerRestaurant: 10
    }));
    assert.deepEqual(restaurantIds(oneRestaurant), ["R001"]);
    assert.equal(oneRestaurant.returnedDishCount, 10);
    assert.equal(oneRestaurant.maxDishesPerResponse, MAX_DISHES_PER_RESPONSE);
    assert.equal(oneRestaurant.restaurants[0].eligibleDishCount, 11);
    assert.equal(oneRestaurant.restaurants[0].returnedDishCount, 10);
    assert.equal(oneRestaurant.restaurants[0].omittedDishCount, 1);
    assert.deepEqual(oneRestaurant.dishLimit, {
      dishesPerRestaurant: 10, requestedDishesPerRestaurant: 10, dishesTruncated: false
    });
    assert.deepEqual(oneRestaurant.pagination, { offset: 1, limit: 1, nextOffset: 2, hasMore: true });

    // The 10-dish cap lowers dishes per restaurant and flags the reduction.
    const capped = expectSearch(await call(client, "search_restaurants", {
      limit: 2, dishesPerRestaurant: 10
    }));
    assert.ok(capped.returnedDishCount <= MAX_DISHES_PER_RESPONSE);
    assert.equal(capped.returnedDishCount, 7); // R005 has 2, R001 shows 5
    assert.deepEqual(capped.dishLimit, {
      dishesPerRestaurant: 5, requestedDishesPerRestaurant: 10, dishesTruncated: true
    });
    assert.deepEqual(capped.restaurants.map(shop => shop.returnedDishCount), [2, 5]);
    assert.deepEqual(capped.restaurants.map(shop => shop.omittedDishCount), [0, 6]);
    assert.deepEqual(capped.pagination, { offset: 0, limit: 2, nextOffset: 2, hasMore: true });
    assert.match(textOf(await call(client, "search_restaurants", {
      limit: 2, dishesPerRestaurant: 10
    })), /capped at 5 to keep at most 10 dishes/i);

    // Page past the end is a successful empty page with full totals.
    const past = expectSearch(await call(client, "search_restaurants", { offset: 10 }));
    assert.deepEqual(past.restaurants, []);
    assert.equal(past.totalRestaurants, 3);
    assert.equal(past.pagination.hasMore, false);
    assert.equal(past.pagination.nextOffset, null);
  });

  await withClient(store, vegToken, async client => {
    // get_menu paginates at most 10 dishes and keeps full menu and eligible counts.
    assert.deepEqual(getMenuInputSchema.parse({ restaurantId: "R001" }), {
      restaurantId: "R001", limit: 10, offset: 0
    });
    const first = expectMenu(await call(client, "get_menu", { restaurantId: "R001" }));
    assert.equal(first.menuSize, 14);
    assert.equal(first.eligibleDishCount, 11);
    assert.equal(first.returnedDishCount, 10);
    assert.equal(first.maxDishesPerResponse, 10);
    assert.deepEqual(first.pagination, { offset: 0, limit: 10, nextOffset: 10, hasMore: true });
    assert.equal(first.dishes.length, 10);
    assert.ok(first.dishes.every(dish => typeof dish.priceRupees === "string"));

    const second = expectMenu(await call(client, "get_menu", { restaurantId: "R001", offset: 10, limit: 10 }));
    assert.equal(second.returnedDishCount, 1);
    assert.deepEqual(second.pagination, { offset: 10, limit: 10, nextOffset: null, hasMore: false });
    assert.equal(second.eligibleDishCount, 11);
    const allIds = [...first.dishes, ...second.dishes].map(dish => dish.dishId);
    assert.equal(new Set(allIds).size, 11);
    assert.ok(!allIds.includes("D0003"));
    assert.ok(!allIds.includes("D0004"));
    assert.ok(!allIds.includes("D0007"));
    assert.ok(allIds.includes("D0001"));

    const page = expectMenu(await call(client, "get_menu", { restaurantId: "R001", offset: 4, limit: 3 }));
    assert.deepEqual(page.dishes.map(dish => dish.dishId), allIds.slice(4, 7));
    assert.deepEqual(page.pagination, { offset: 4, limit: 3, nextOffset: 7, hasMore: true });

    const past = expectMenu(await call(client, "get_menu", { restaurantId: "R001", offset: 100 }));
    assert.deepEqual(past.dishes, []);
    assert.equal(past.eligibleDishCount, 11);
    assert.equal(past.pagination.hasMore, false);
    assert.equal(past.pagination.nextOffset, null);
  });
});

test("MCP tools invoke the Prisma-backed restaurant services with authenticated saved profiles", async () => {
  const { store } = createMemoryStore();
  const { pat } = await bengaluruUser(store);
  const rows = [{
    id: "R010", name: "Service Dosa", city: "Bengaluru", cuisine: "South Indian", open: true,
    lat: 12.9716, lng: 77.5946, rating: 4.4,
    dishes: [{
      id: "D1001", restaurantId: "R010", name: "Service Masala Dosa", kind: "veg",
      jainFriendly: false, allergens: [], spiceLevel: 2, pricePaise: 27_200, prepMinutes: 10
    }]
  }];
  const calls = { search: 0, menu: [] as string[] };
  const db = {
    restaurant: {
      async findMany(args: { where: { city: string; open: boolean } }) {
        calls.search++;
        return rows.filter(row => row.city === args.where.city && row.open === args.where.open);
      },
      async findUnique(args: { where: { id: string } }) {
        calls.menu.push(args.where.id);
        return rows.find(row => row.id === args.where.id) ?? null;
      }
    },
    dish: { async findFirst() { return null; } }
  } as unknown as PrismaClient;
  const prismaServices: McpCatalogueServices = {
    searchRestaurants: (profile, filters, options) => searchRestaurants(db, profile, filters, options),
    getMenu: (profile, restaurantId) => getMenu(db, profile, restaurantId)
  };

  await withClient(store, pat, async client => {
    const search = expectSearch(await call(client, "search_restaurants", {}));
    assert.equal(search.totalRestaurants, 1);
    assert.deepEqual(restaurantIds(search), ["R010"]);
    assert.equal(search.restaurants[0].dishes[0].priceRupees, "272.00");
    assert.equal(calls.search, 1);

    const menu = expectMenu(await call(client, "get_menu", { restaurantId: "R010" }));
    assert.equal(menu.name, "Service Dosa");
    assert.equal(menu.menuSize, 1);
    assert.equal(menu.eligibleDishCount, 1);
    assert.equal(menu.dishes[0].priceRupees, "272.00");
    assert.equal(menu.dishes[0].etaMinutes, 10);
    assert.deepEqual(calls.menu, ["R010"]); // one service read per tool call

    // Unknown IDs still return a structured service error through the Prisma service.
    const unknown = expectFailure(await call(client, "get_menu", { restaurantId: "R999" }), "RESTAURANT_NOT_FOUND");
    assert.match(unknown, /could not find/i);
    assert.deepEqual(calls.menu, ["R010", "R999"]);
  }, prismaServices);
});

test("catalogue and unexpected service failures return a safe CATALOGUE_UNAVAILABLE error", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store);

  const secret = new Error("postgresql://user:secret@db.internal:5432/neondb failed");
  const failingDb = {
    restaurant: {
      async findMany() { throw secret; },
      async findUnique() { throw secret; }
    },
    dish: {
      async findFirst() { throw secret; }
    }
  } as unknown as PrismaClient;
  const failingServices: McpCatalogueServices = {
    searchRestaurants: (profile, filters, options) => searchRestaurants(failingDb, profile, filters, options),
    getMenu: (profile, restaurantId) => getMenu(failingDb, profile, restaurantId)
  };

  await withClient(store, token, async client => {
    for (const result of [
      await call(client, "search_restaurants", {}),
      await call(client, "get_menu", { restaurantId: "R001" })
    ]) {
      const text = expectFailure(result, "CATALOGUE_UNAVAILABLE");
      assert.match(text, /temporarily unavailable/i);
      assert.doesNotMatch(text, /postgresql|secret|db\.internal|5432|neondb/i);
      assert.ok(!text.includes("stack"));
    }
  }, failingServices);

  const throwing: McpCatalogueServices = {
    async searchRestaurants() { throw new Error("raw database path C:\\secret"); },
    async getMenu() { throw new Error("raw database path C:\\secret"); }
  };
  await withClient(store, token, async client => {
    for (const result of [
      await call(client, "search_restaurants", {}),
      await call(client, "get_menu", { restaurantId: "R001" })
    ]) {
      const text = expectFailure(result, "CATALOGUE_UNAVAILABLE");
      assert.doesNotMatch(text, /secret|database path|C:\\/i);
    }
  }, throwing);
});

test("formatRupees converts integer paise exactly and rejects invalid amounts", () => {
  assert.equal(formatRupees(0), "0.00");
  assert.equal(formatRupees(5), "0.05");
  assert.equal(formatRupees(50), "0.50");
  assert.equal(formatRupees(27_200), "272.00");
  assert.equal(formatRupees(30_000), "300.00");
  assert.equal(formatRupees(30_001), "300.01");
  assert.equal(formatRupees(200_000), "2000.00");
  assert.equal(formatRupees(2_147_483_647), "21474836.47");
  for (const bad of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => formatRupees(bad), RangeError);
  }
});
