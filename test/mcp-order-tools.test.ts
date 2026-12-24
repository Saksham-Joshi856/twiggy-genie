import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AccountStore } from "../src/auth/store.ts";
import { handleCheckout } from "../src/app/api/orders/handler.ts";
import { handleTracking } from "../src/app/api/orders/tracking.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import {
  cancelOrderInputSchema,
  cancelOrderOutputSchema,
  trackOrderInputSchema,
  trackOrderOutputSchema,
  type McpServices
} from "../src/mcp/tools.ts";
import {
  checkoutForStore,
  createMemoryStore,
  issueEvalToken,
  ordersForStore,
  servicesFor,
  signupPersonalToken,
  testOrigin,
  trackingForStore
} from "./mcp-fixture.ts";

const mcpUrl = new URL(testOrigin + "/mcp");

type ToolResult = CallToolResult;
type TrackedOutput = ReturnType<typeof trackOrderOutputSchema.parse>;
type CancelOutput = ReturnType<typeof cancelOrderOutputSchema.parse>;
type RestTrackedOrder = {
  id: string; restaurantId: string; restaurant: string; totalPaise: number; deliveryCity: string;
  placedAt: string; etaMinutes: number; simulationSpeed: number; status: string;
  timeline: { status: string; at: string | null }[]; canCancel: boolean;
  estimatedDeliveryAt: string | null;
  items: { dishId: string; dishName: string; unitPricePaise: number; quantity: number }[];
};

function rupees(paise: number) {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
}

async function connectClient(
  store: AccountStore,
  token: string,
  services: McpServices = servicesFor(store)
) {
  const client = new Client({ name: "mcp-order-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { authorization: "Bearer " + token } },
    fetch: async (input, init) => {
      const request = new Request(input, init);
      return handleMcpRequest(request, store, services);
    }
  });
  await client.connect(transport);
  return { client, transport };
}

async function withClient<T>(
  store: AccountStore,
  token: string,
  run: (client: Client) => Promise<T>,
  services?: McpServices
) {
  const { client, transport } = await connectClient(store, token, services);
  try {
    return await run(client);
  } finally {
    await transport.close();
    await client.close();
  }
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  await client.listTools();
  return (await client.callTool({ name, arguments: args })) as ToolResult;
}

function textOf(result: ToolResult) {
  const first = result.content[0];
  assert.ok(first && first.type === "text", "expected a text content block");
  return first.text;
}

function expectFailure(result: ToolResult, code: string) {
  assert.equal(result.isError, true);
  const text = textOf(result);
  assert.match(text, new RegExp("\\[" + code + "\\]"));
  assert.equal(result.structuredContent, undefined);
  return text;
}

function expectTrack(result: ToolResult): TrackedOutput {
  assert.notEqual(result.isError, true, "track_order must succeed: " + textOf(result));
  return trackOrderOutputSchema.parse(result.structuredContent);
}

function expectCancel(result: ToolResult): CancelOutput {
  assert.notEqual(result.isError, true, "cancel_order must succeed: " + textOf(result));
  return cancelOrderOutputSchema.parse(result.structuredContent);
}

async function addDish(client: Client, dishId: string, quantity = 1) {
  const result = await call(client, "add_to_cart", { dishId, quantity });
  assert.notEqual(result.isError, true, "add_to_cart must succeed: " + textOf(result));
}

async function placeTestOrder(client: Client, adds: [string, number][] = [["D0001", 1]]) {
  for (const [dishId, quantity] of adds) await addDish(client, dishId, quantity);
  const preview = await call(client, "preview_order", {});
  assert.notEqual(preview.isError, true, "preview_order must succeed: " + textOf(preview));
  const previewData = preview.structuredContent as { confirmationId: string };
  const placed = await call(client, "place_order", {
    confirmationId: previewData.confirmationId,
    approved: true,
    idempotencyKey: randomUUID()
  });
  assert.notEqual(placed.isError, true, "place_order must succeed: " + textOf(placed));
  const output = placed.structuredContent as { order: { orderId: string } };
  return output.order.orderId;
}

function evalProfile(budget = 1000) {
  return { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget };
}

test("order tool schemas are strict and require explicit cancellation confirmation", () => {
  const orderId = randomUUID();
  assert.deepEqual(trackOrderInputSchema.parse({ orderId }), { orderId });
  for (const bad of [
    {},
    { orderId: 123 },
    { orderId: "x".repeat(101) },
    { orderId, userId: "x" },
    { orderId, accountId: "x" },
    { orderId, status: "DELIVERED" },
    { orderId, confirmed: true }
  ]) {
    assert.equal(trackOrderInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }

  assert.deepEqual(cancelOrderInputSchema.parse({ orderId, confirmed: true }), { orderId, confirmed: true });
  for (const bad of [
    { orderId },
    { orderId, confirmed: false },
    { orderId, confirmed: "true" },
    { orderId, confirmed: 1 },
    { orderId, confirmed: true, userId: "x" },
    { orderId, confirmed: true, accountId: "x" },
    { orderId, confirmed: true, status: "CANCELLED" },
    { orderId, confirmed: true, pricePaise: 1 },
    { orderId, confirmed: true, totalRupees: "1.00" },
    { confirmed: true }
  ]) {
    assert.equal(cancelOrderInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
  assert.equal(trackOrderOutputSchema.safeParse({}).success, false);
  assert.equal(cancelOrderOutputSchema.safeParse({}).success, false);
});

test("track_order returns the persisted order items, exact rupee prices, status and timeline", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, evalProfile());

  await withClient(store, token, async client => {
    const orderId = await placeTestOrder(client, [["D0001", 1], ["D0005", 2]]);
    const result = await call(client, "track_order", { orderId });
    const order = expectTrack(result);
    assert.deepEqual(order, {
      ok: true,
      currency: "INR",
      orderId,
      restaurant: { restaurantId: "R001", name: "Dosa Corner" },
      items: [
        { dishId: "D0001", name: "Masala Dosa", quantity: 1, unitRupees: "272.00", lineRupees: "272.00" },
        { dishId: "D0005", name: "Jain Idli", quantity: 2, unitRupees: "150.00", lineRupees: "300.00" }
      ],
      totalRupees: "572.00",
      status: "PLACED",
      placedAt: "2026-12-23T12:00:00.000Z",
      etaMinutes: 10,
      estimatedDeliveryAt: "2026-12-23T12:10:00.000Z",
      simulationSpeed: 1,
      deliveryCity: "Bengaluru",
      canCancel: true,
      timeline: [
        { status: "PLACED", at: "2026-12-23T12:00:00.000Z" },
        { status: "ACCEPTED", at: null },
        { status: "PREPARING", at: null },
        { status: "OUT_FOR_DELIVERY", at: null },
        { status: "DELIVERED", at: null }
      ]
    });
    assert.ok(!("totalPaise" in order));
    assert.ok(!("unitPricePaise" in order.items[0]));
    assert.ok(!("deliveryAddress" in order));
    assert.ok(!JSON.stringify(order).includes(token));
    assert.ok(!JSON.stringify(order).includes("ord_"));
    assert.ok(!("userId" in order));

    const text = textOf(result);
    assert.match(text, /Order status: order /);
    assert.match(text, /Dosa Corner \(R001\)/);
    assert.match(text, /Status: PLACED\. This order can still be cancelled before preparation starts\./);
    assert.match(text, /Total: ₹572\.00 INR/);
    assert.match(text, /Timeline: PLACED at 2026-12-23T12:00:00\.000Z/);
    assert.match(text, /ACCEPTED \(not reached\)/);
    assert.match(text, /simulated order/i);
  });

  assert.equal(ordersForStore(store).length, 1);
  assert.equal(ordersForStore(store)[0].status, "PLACED");
  assert.equal(ordersForStore(store)[0].restaurantId, "R001");
});

test("track_order persists simulated status progression at exact time boundaries", async () => {
  const { store, clock } = createMemoryStore();
  const token = await issueEvalToken(store, evalProfile());
  const start = clock.now.getTime();
  const at = (ms: number) => new Date(start + ms);

  await withClient(store, token, async client => {
    const orderId = await placeTestOrder(client);

    clock.now = at(59_999);
    let order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "PLACED");
    assert.equal(order.canCancel, true);
    assert.equal(ordersForStore(store)[0].status, "PLACED");

    clock.now = at(60_000);
    order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "ACCEPTED");
    assert.equal(order.canCancel, true);
    assert.equal(order.timeline[1].at, at(60_000).toISOString());
    assert.equal(ordersForStore(store)[0].status, "ACCEPTED");

    clock.now = at(179_999);
    order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "ACCEPTED");
    assert.equal(order.canCancel, true);

    clock.now = at(180_000);
    order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "PREPARING");
    assert.equal(order.canCancel, false);
    assert.equal(order.timeline[2].at, at(180_000).toISOString());
    assert.equal(ordersForStore(store)[0].status, "PREPARING");

    clock.now = at(420_000);
    order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "OUT_FOR_DELIVERY");
    assert.equal(order.canCancel, false);

    clock.now = at(600_000);
    order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "DELIVERED");
    assert.equal(order.canCancel, false);
    assert.equal(order.estimatedDeliveryAt, null);
    assert.deepEqual(order.timeline, [
      { status: "PLACED", at: at(0).toISOString() },
      { status: "ACCEPTED", at: at(60_000).toISOString() },
      { status: "PREPARING", at: at(180_000).toISOString() },
      { status: "OUT_FOR_DELIVERY", at: at(420_000).toISOString() },
      { status: "DELIVERED", at: at(600_000).toISOString() }
    ]);
    assert.match(textOf(await call(client, "track_order", { orderId })), /delivered and cannot be cancelled/i);
  });

  // A late first read fills every missed milestone with its due timestamp.
  const lateToken = await issueEvalToken(store, evalProfile());
  const latePlaced = await withClient(store, lateToken, async client => {
    clock.now = at(0);
    return placeTestOrder(client);
  });
  clock.now = at(10 * 60_000);
  await withClient(store, lateToken, async client => {
    const order = expectTrack(await call(client, "track_order", { orderId: latePlaced }));
    assert.equal(order.status, "DELIVERED");
    assert.equal(order.placedAt, at(0).toISOString());
    assert.deepEqual(order.timeline.map(event => event.at), [
      at(0), at(60_000), at(180_000), at(420_000), at(600_000)
    ].map(time => time.toISOString()));
  });
});

test("invalid, unknown and other users' order IDs return safe errors without leaking existence", async () => {
  const { store } = createMemoryStore();
  const ownerToken = await issueEvalToken(store, evalProfile());
  const otherToken = await issueEvalToken(store, evalProfile());

  const orderId = await withClient(store, ownerToken, placeTestOrder);

  await withClient(store, ownerToken, async client => {
    for (const bad of [
      "", "not-a-uuid", "D0001", "0123456789ab4cde8fab0123456789ab",
      "01234567-89ab-4cde-8fab-0123456789ag", "01234567-89ab-4cde-8fab-0123456789ab-extra",
      "01234567-89ab-4cde-8fab-0123456789ab\n"
    ]) {
      assert.match(expectFailure(await call(client, "track_order", { orderId: bad }), "INVALID_INPUT"), /orderId/);
      assert.match(expectFailure(await call(client, "cancel_order", { orderId: bad, confirmed: true }), "INVALID_INPUT"), /orderId/);
    }

    const unknownId = randomUUID();
    const unknownText = expectFailure(await call(client, "track_order", { orderId: unknownId }), "ORDER_NOT_FOUND");
    assert.equal(unknownText, "Error [ORDER_NOT_FOUND]: Order unavailable.");
    assert.equal(
      expectFailure(await call(client, "cancel_order", { orderId: unknownId, confirmed: true }), "ORDER_NOT_FOUND"),
      unknownText
    );

    // The owner can still track the untouched order.
    const order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "PLACED");
    assert.equal(order.canCancel, true);
  });

  await withClient(store, otherToken, async client => {
    const trackText = expectFailure(await call(client, "track_order", { orderId }), "ORDER_NOT_FOUND");
    assert.equal(trackText, "Error [ORDER_NOT_FOUND]: Order unavailable.");
    assert.doesNotMatch(trackText, /Dosa|R001|PLACED|572/);
    const cancelText = expectFailure(await call(client, "cancel_order", { orderId, confirmed: true }), "ORDER_NOT_FOUND");
    assert.equal(cancelText, trackText);
  });

  await withClient(store, ownerToken, async client => {
    const order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "PLACED");
    assert.equal(order.canCancel, true);
  });
  assert.equal(ordersForStore(store).length, 1);
  assert.equal(ordersForStore(store)[0].userId, "eval-0");
});

test("cancel_order cancels an eligible order, preserves the timeline and is safe to repeat", async () => {
  const { store, clock } = createMemoryStore();
  const token = await issueEvalToken(store, evalProfile());
  const start = clock.now.getTime();

  await withClient(store, token, async client => {
    const orderId = await placeTestOrder(client);
    // A later cart is unrelated and must not be changed by cancelling the order.
    await addDish(client, "D0005");

    clock.now = new Date(start + 30_000);
    const result = await call(client, "cancel_order", { orderId, confirmed: true });
    const cancelled = expectCancel(result);
    assert.deepEqual(cancelled, {
      ok: true,
      currency: "INR",
      orderId,
      restaurant: { restaurantId: "R001", name: "Dosa Corner" },
      items: [
        { dishId: "D0001", name: "Masala Dosa", quantity: 1, unitRupees: "272.00", lineRupees: "272.00" }
      ],
      totalRupees: "272.00",
      status: "CANCELLED",
      placedAt: new Date(start).toISOString(),
      etaMinutes: 10,
      estimatedDeliveryAt: null,
      simulationSpeed: 1,
      deliveryCity: "Bengaluru",
      canCancel: false,
      timeline: [
        { status: "PLACED", at: new Date(start).toISOString() },
        { status: "CANCELLED", at: new Date(start + 30_000).toISOString() }
      ]
    });
    const text = textOf(result);
    assert.match(text, /Cancellation result: order /);
    assert.match(text, /Status: CANCELLED\. This order is cancelled\. Cancellation is permanent/i);
    assert.match(text, /not restored/i);

    const cart = (await call(client, "view_cart", {})).structuredContent as {
      version: number; itemCount: number; items: { dishId: string; quantity: number }[];
    };
    assert.equal(cart.version, 3); // D0001 add (1), placement clear (2), D0005 add (3)
    assert.deepEqual(cart.items.map(item => [item.dishId, item.quantity]), [["D0005", 1]]);

    // Repeating the cancellation immediately returns the same state.
    const repeat = expectCancel(await call(client, "cancel_order", { orderId, confirmed: true }));
    assert.deepEqual(repeat, cancelled);

    // A cancelled order never progresses to delivered, even long after its ETA.
    clock.now = new Date(start + 30 * 60_000);
    const tracked = expectTrack(await call(client, "track_order", { orderId }));
    assert.deepEqual(tracked, cancelled);
    assert.equal(tracked.timeline.filter(event => event.status === "CANCELLED").length, 1);
    assert.ok(!tracked.timeline.some(event => event.status === "DELIVERED"));

    // Cancelling again after the original delivery time keeps the same cancelled state.
    const lateRepeat = expectCancel(await call(client, "cancel_order", { orderId, confirmed: true }));
    assert.deepEqual(lateRepeat, cancelled);
    const persisted = ordersForStore(store)[0];
    assert.equal(persisted.status, "CANCELLED");
    assert.equal(persisted.cancelledAt?.toISOString(), new Date(start + 30_000).toISOString());
    assert.equal(persisted.deliveredAt, null);
  });

  assert.equal(ordersForStore(store).length, 1);
  assert.equal(ordersForStore(store)[0].cancelledAt?.toISOString(), new Date(start + 30_000).toISOString());
});

test("cancellation eligibility boundaries: ACCEPTED is eligible, preparation start is too late", async () => {
  const { store, clock } = createMemoryStore();
  const firstToken = await issueEvalToken(store, evalProfile());
  const secondToken = await issueEvalToken(store, evalProfile());
  const start = clock.now.getTime();
  const at = (ms: number) => new Date(start + ms);

  const firstOrder = await withClient(store, firstToken, placeTestOrder);
  const secondOrder = await withClient(store, secondToken, placeTestOrder);

  await withClient(store, firstToken, async client => {
    // 1 ms before preparation starts the order is ACCEPTED and still cancellable.
    clock.now = at(179_999);
    const before = expectTrack(await call(client, "track_order", { orderId: firstOrder }));
    assert.equal(before.status, "ACCEPTED");
    assert.equal(before.canCancel, true);
    assert.equal(before.timeline[1].at, at(60_000).toISOString());

    const cancelled = expectCancel(await call(client, "cancel_order", { orderId: firstOrder, confirmed: true }));
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.canCancel, false);
    assert.equal(cancelled.estimatedDeliveryAt, null);
    assert.deepEqual(cancelled.timeline, [
      { status: "PLACED", at: at(0).toISOString() },
      { status: "ACCEPTED", at: at(60_000).toISOString() },
      { status: "CANCELLED", at: at(179_999).toISOString() }
    ]);
  });

  await withClient(store, secondToken, async client => {
    // Exactly at preparation start cancellation closes; rejected calls leave the order uncancelled.
    clock.now = at(180_000);
    const preparing = expectTrack(await call(client, "track_order", { orderId: secondOrder }));
    assert.equal(preparing.status, "PREPARING");
    assert.equal(preparing.canCancel, false);
    const tooLate = expectFailure(await call(client, "cancel_order", { orderId: secondOrder, confirmed: true }), "TOO_LATE_TO_CANCEL");
    assert.match(tooLate, /preparation started/i);
    assert.deepEqual(expectTrack(await call(client, "track_order", { orderId: secondOrder })), preparing);
    assert.ok(!preparing.timeline.some(event => event.status === "CANCELLED"));

    clock.now = at(420_000);
    const out = expectTrack(await call(client, "track_order", { orderId: secondOrder }));
    assert.equal(out.status, "OUT_FOR_DELIVERY");
    assert.equal(out.canCancel, false);
    expectFailure(await call(client, "cancel_order", { orderId: secondOrder, confirmed: true }), "TOO_LATE_TO_CANCEL");
    assert.deepEqual(expectTrack(await call(client, "track_order", { orderId: secondOrder })), out);

    clock.now = at(600_000);
    const delivered = expectTrack(await call(client, "track_order", { orderId: secondOrder }));
    assert.equal(delivered.status, "DELIVERED");
    assert.equal(delivered.canCancel, false);
    assert.equal(delivered.estimatedDeliveryAt, null);
    assert.deepEqual(delivered.timeline.map(event => event.status), [
      "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"
    ]);
    expectFailure(await call(client, "cancel_order", { orderId: secondOrder, confirmed: true }), "TOO_LATE_TO_CANCEL");
    assert.deepEqual(expectTrack(await call(client, "track_order", { orderId: secondOrder })), delivered);
  });

  await withClient(store, firstToken, async client => {
    clock.now = at(600_000);
    const cancelled = expectTrack(await call(client, "track_order", { orderId: firstOrder }));
    assert.equal(cancelled.status, "CANCELLED");
    assert.ok(!cancelled.timeline.some(event => event.status === "DELIVERED"));
    assert.equal(cancelled.timeline.filter(event => event.status === "CANCELLED").length, 1);
  });
});

test("concurrent cancellation returns the same cancelled order and adds one timeline event", async () => {
  const { store, clock } = createMemoryStore();
  const token = await issueEvalToken(store, evalProfile());
  const start = clock.now.getTime();
  const orderId = await withClient(store, token, placeTestOrder);

  clock.now = new Date(start + 5_000);
  const first = await connectClient(store, token);
  const second = await connectClient(store, token);
  let a: TrackedOutput;
  let b: TrackedOutput;
  try {
    await Promise.all([first.client.listTools(), second.client.listTools()]);
    const args = { orderId, confirmed: true };
    const [firstResult, secondResult] = await Promise.all([
      first.client.callTool({ name: "cancel_order", arguments: args }) as Promise<ToolResult>,
      second.client.callTool({ name: "cancel_order", arguments: args }) as Promise<ToolResult>
    ]);
    a = expectCancel(firstResult);
    b = expectCancel(secondResult);
  } finally {
    await first.transport.close();
    await first.client.close();
    await second.transport.close();
    await second.client.close();
  }
  assert.deepEqual(a, b);
  assert.equal(a.status, "CANCELLED");
  assert.equal(a.timeline.filter(event => event.status === "CANCELLED").length, 1);
  assert.equal(a.timeline.at(-1)?.at, new Date(start + 5_000).toISOString());
  const persisted = ordersForStore(store)[0];
  assert.equal(persisted.status, "CANCELLED");
  assert.equal(persisted.cancelledAt?.toISOString(), new Date(start + 5_000).toISOString());
});

test("REST-created orders track and cancel through MCP and MCP orders track and cancel through REST", async () => {
  const { store, clock } = createMemoryStore();
  const firstToken = await issueEvalToken(store, evalProfile());
  const secondToken = await issueEvalToken(store, evalProfile());
  const checkout = checkoutForStore(store);
  const tracking = trackingForStore(store);
  const start = clock.now.getTime();
  const at = (ms: number) => new Date(start + ms);

  const restCheckout = async (token: string, type: "preview" | "place", body: object) => {
    const response = await handleCheckout(new Request(testOrigin + "/api/orders/" + type, {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(body)
    }), type, store, checkout);
    return { status: response.status, data: await response.json() };
  };
  const restGet = async (token: string, id: string) => {
    const response = await handleTracking(new Request(testOrigin + "/api/orders/" + id, {
      headers: { authorization: "Bearer " + token }
    }), store, tracking, id);
    return { status: response.status, data: await response.json() };
  };
  const restCancel = async (token: string, id: string) => {
    const response = await handleTracking(new Request(testOrigin + "/api/orders/" + id + "/cancel", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ confirmed: true })
    }), store, tracking, id);
    return { status: response.status, data: await response.json() };
  };
  const compare = (mcp: TrackedOutput, rest: RestTrackedOrder) => {
    assert.equal(mcp.orderId, rest.id);
    assert.deepEqual(mcp.restaurant, { restaurantId: rest.restaurantId, name: rest.restaurant });
    assert.equal(mcp.totalRupees, rupees(rest.totalPaise));
    assert.deepEqual(mcp.items, rest.items.map(item => ({
      dishId: item.dishId,
      name: item.dishName,
      quantity: item.quantity,
      unitRupees: rupees(item.unitPricePaise),
      lineRupees: rupees(item.unitPricePaise * item.quantity)
    })));
    assert.equal(mcp.status, rest.status);
    assert.equal(mcp.placedAt, rest.placedAt);
    assert.equal(mcp.etaMinutes, rest.etaMinutes);
    assert.equal(mcp.simulationSpeed, rest.simulationSpeed);
    assert.equal(mcp.deliveryCity, rest.deliveryCity);
    assert.equal(mcp.canCancel, rest.canCancel);
    assert.equal(mcp.estimatedDeliveryAt, rest.estimatedDeliveryAt);
    assert.deepEqual(mcp.timeline, rest.timeline);
  };

  // REST preview and placement create the order; MCP tracks and cancels it.
  let restOrderId: string;
  await withClient(store, firstToken, async client => {
    await addDish(client, "D0001");
    const preview = await restCheckout(firstToken, "preview", {});
    assert.equal(preview.status, 200);
    const placed = await restCheckout(firstToken, "place", {
      confirmationId: preview.data.preview.confirmationId, approved: true, idempotencyKey: randomUUID()
    });
    assert.equal(placed.status, 200);
    restOrderId = placed.data.order.id as string;

    const trackedResult = await call(client, "track_order", { orderId: restOrderId });
    const tracked = expectTrack(trackedResult);
    const rest = await restGet(firstToken, restOrderId);
    assert.equal(rest.status, 200);
    compare(tracked, rest.data.order);
    assert.equal(tracked.status, "PLACED");
    assert.equal(tracked.totalRupees, "272.00");
    assert.equal(rest.data.order.totalPaise, 27200);

    clock.now = at(10_000);
    const cancelledResult = await call(client, "cancel_order", { orderId: restOrderId, confirmed: true });
    const cancelled = expectCancel(cancelledResult);
    assert.equal(cancelled.status, "CANCELLED");
    const restAfter = await restGet(firstToken, restOrderId);
    assert.equal(restAfter.status, 200);
    compare(cancelled, restAfter.data.order);
    assert.equal(restAfter.data.order.status, "CANCELLED");
    assert.equal(restAfter.data.order.canCancel, false);
    assert.equal(restAfter.data.order.estimatedDeliveryAt, null);
    assert.equal(restAfter.data.order.timeline.filter((event: { status: string }) => event.status === "CANCELLED").length, 1);

    const restRepeat = await restCancel(firstToken, restOrderId);
    assert.equal(restRepeat.status, 200);
    compare(cancelled, restRepeat.data.order);
  });

  // MCP placement creates the order; REST tracks and cancels it.
  clock.now = at(0);
  let mcpOrderId: string;
  await withClient(store, secondToken, async client => {
    mcpOrderId = await placeTestOrder(client, [["D0005", 2]]);
    const rest = await restGet(secondToken, mcpOrderId);
    assert.equal(rest.status, 200);
    const tracked = expectTrack(await call(client, "track_order", { orderId: mcpOrderId }));
    compare(tracked, rest.data.order);
    assert.equal(tracked.totalRupees, "300.00");
    assert.equal(tracked.items[0].lineRupees, "300.00");
    assert.equal(rest.data.order.totalPaise, 30000);

    // Another authenticated account cannot read or cancel the order through REST.
    const foreignGet = await restGet(firstToken, mcpOrderId);
    assert.equal(foreignGet.status, 404);
    assert.equal(foreignGet.data.error.code, "ORDER_NOT_FOUND");
    const foreignCancel = await restCancel(firstToken, mcpOrderId);
    assert.equal(foreignCancel.status, 404);
    assert.equal(foreignCancel.data.error.code, "ORDER_NOT_FOUND");

    clock.now = at(20_000);
    const restCancelled = await restCancel(secondToken, mcpOrderId);
    assert.equal(restCancelled.status, 200);
    assert.equal(restCancelled.data.order.status, "CANCELLED");
    const trackedAfter = expectTrack(await call(client, "track_order", { orderId: mcpOrderId }));
    compare(trackedAfter, restCancelled.data.order);
    assert.equal(trackedAfter.status, "CANCELLED");
    assert.equal(trackedAfter.timeline.at(-1)?.at, at(20_000).toISOString());

    // MCP repeat after REST cancellation returns the same cancelled order.
    const mcpRepeat = expectCancel(await call(client, "cancel_order", { orderId: mcpOrderId, confirmed: true }));
    compare(mcpRepeat, restCancelled.data.order);
  });

  assert.equal(ordersForStore(store).length, 2);
  assert.equal(ordersForStore(store).filter(order => order.id === restOrderId!).length, 1);
  assert.equal(ordersForStore(store).filter(order => order.id === mcpOrderId!).length, 1);
});

test("personal and evaluation tokens work and unauthenticated, foreign-origin and bypass-field calls are rejected", async () => {
  const { store, clock } = createMemoryStore();
  const { pat, patInfo } = await signupPersonalToken(store, "tracker@example.test", {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });
  const services = servicesFor(store);

  const rawCall = (name: string, args: object, headers: Record<string, string> = {}) =>
    handleMcpRequest(new Request(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
    }), store, services);

  const sampleId = randomUUID();
  for (const [name, args] of [
    ["track_order", { orderId: sampleId }],
    ["cancel_order", { orderId: sampleId, confirmed: true }]
  ] as const) {
    const result = await rawCall(name, args);
    assert.equal(result.status, 401);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  }

  const unauth = new Client({ name: "unauth-orders", version: "1.0.0" });
  const unauthTransport = new StreamableHTTPClientTransport(mcpUrl, {
    fetch: (input, init) => handleMcpRequest(new Request(input, init), store, services)
  });
  await assert.rejects(
    () => unauth.connect(unauthTransport),
    err => err instanceof StreamableHTTPError && err.code === 401
  );
  await unauthTransport.close();

  for (const [name, args] of [
    ["track_order", { orderId: sampleId }],
    ["cancel_order", { orderId: sampleId, confirmed: true }]
  ] as const) {
    const foreign = await rawCall(name, args, { authorization: "Bearer " + pat, origin: "https://evil.example" });
    assert.equal(foreign.status, 403);
  }

  await withClient(store, pat, async client => {
    const orderId = await placeTestOrder(client);
    const before = expectTrack(await call(client, "track_order", { orderId }));
    for (const [name, args] of [
      ["track_order", { orderId, userId: "other-user" }],
      ["track_order", { orderId, accountId: "other-user" }],
      ["track_order", { orderId, status: "DELIVERED" }],
      ["track_order", { orderId, speed: 10 }],
      ["cancel_order", { orderId, confirmed: true, userId: "other-user" }],
      ["cancel_order", { orderId, confirmed: true, accountId: "other-user" }],
      ["cancel_order", { orderId, confirmed: true, status: "CANCELLED" }],
      ["cancel_order", { orderId, confirmed: true, pricePaise: 1 }],
      ["cancel_order", { orderId }],
      ["cancel_order", { orderId, confirmed: false }],
      ["cancel_order", { orderId, confirmed: "true" }]
    ] as [string, Record<string, unknown>][]) {
      const result = await call(client, name, args);
      assert.equal(result.isError, true, name + " " + JSON.stringify(args));
      assert.match(textOf(result), /Input validation error/i);
      assert.equal(result.structuredContent, undefined);
    }
    assert.deepEqual(expectTrack(await call(client, "track_order", { orderId })), before);

    clock.now = new Date(clock.now.getTime() + 10_000);
    const cancelled = expectCancel(await call(client, "cancel_order", { orderId, confirmed: true }));
    assert.equal(cancelled.status, "CANCELLED");
  });

  // A revoked personal token is rejected at the HTTP boundary.
  assert.equal(await store.revokePersonal("tracker@example.test", patInfo.id), true);
  const revoked = await rawCall("track_order", { orderId: sampleId }, { authorization: "Bearer " + pat });
  assert.equal(revoked.status, 401);

  // Evaluation tokens resolve to their own account and can track and cancel their own order.
  const evalToken = await issueEvalToken(store, evalProfile());
  const evalOrderId = await withClient(store, evalToken, placeTestOrder);
  await withClient(store, evalToken, async client => {
    assert.equal(expectTrack(await call(client, "track_order", { orderId: evalOrderId })).status, "PLACED");
    assert.equal(
      expectCancel(await call(client, "cancel_order", { orderId: evalOrderId, confirmed: true })).status,
      "CANCELLED"
    );
  });
});

test("order service failures return safe ORDERS_UNAVAILABLE errors without internal details", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, evalProfile());
  const orderId = await withClient(store, token, placeTestOrder);
  const secret = "postgresql://user:secret@db.internal:5432/neondb failed";
  const failing: McpServices = {
    ...servicesFor(store),
    tracking: async () => { throw new Error(secret); }
  };

  await withClient(store, token, async client => {
    for (const result of [
      await call(client, "track_order", { orderId }),
      await call(client, "cancel_order", { orderId, confirmed: true })
    ]) {
      const text = expectFailure(result, "ORDERS_UNAVAILABLE");
      assert.match(text, /Couldn’t check orders\. Try again\./);
      assert.doesNotMatch(text, /postgresql|secret|db\.internal|5432|neondb|stack/i);
      assert.equal(result.structuredContent, undefined);
    }
  }, failing);

  await withClient(store, token, async client => {
    const order = expectTrack(await call(client, "track_order", { orderId }));
    assert.equal(order.status, "PLACED");
    assert.equal(order.canCancel, true);
  });
  assert.equal(ordersForStore(store).length, 1);
});
