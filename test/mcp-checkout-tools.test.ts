import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AccountStore } from "../src/auth/store.ts";
import { previewLifetimeMs } from "../src/commerce/checkout.ts";
import { handleCheckout } from "../src/app/api/orders/handler.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import {
  placeOrderInputSchema,
  placeOrderOutputSchema,
  previewOrderInputSchema,
  previewOrderOutputSchema,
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
  toolCatalogue
} from "./mcp-fixture.ts";

const mcpUrl = new URL(testOrigin + "/mcp");

type ToolResult = CallToolResult;
type PreviewOutput = ReturnType<typeof previewOrderOutputSchema.parse>;
type PlaceOutput = ReturnType<typeof placeOrderOutputSchema.parse>;

const previewId = () => "ord_" + "a".repeat(43);
const orderKey = () => randomUUID();

async function connectClient(
  store: AccountStore,
  token: string,
  services: McpServices = servicesFor(store)
) {
  const client = new Client({ name: "mcp-checkout-test", version: "1.0.0" });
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

function expectPreview(result: ToolResult): PreviewOutput {
  assert.notEqual(result.isError, true, "preview_order must succeed: " + textOf(result));
  return previewOrderOutputSchema.parse(result.structuredContent);
}

function expectPlace(result: ToolResult): PlaceOutput {
  assert.notEqual(result.isError, true, "place_order must succeed: " + textOf(result));
  return placeOrderOutputSchema.parse(result.structuredContent);
}

async function addDish(client: Client, dishId: string, quantity = 1) {
  const result = await call(client, "add_to_cart", { dishId, quantity });
  assert.notEqual(result.isError, true, "add_to_cart must succeed: " + textOf(result));
}

async function previewOrder(client: Client, args: Record<string, unknown> = {}) {
  return expectPreview(await call(client, "preview_order", args));
}

async function placeOrder(client: Client, args: Record<string, unknown>) {
  return expectPlace(await call(client, "place_order", args));
}

test("checkout tool schemas are strict and require explicit approval", () => {
  assert.deepEqual(previewOrderInputSchema.parse({}), {});
  assert.deepEqual(previewOrderInputSchema.parse({ cartVersion: 0 }), { cartVersion: 0 });
  for (const bad of [
    { cartVersion: -1 },
    { cartVersion: 1.5 },
    { cartVersion: "1" },
    { cartVersion: 1, userId: "x" },
    { cartVersion: 1, accountId: "x" },
    { savedProfile: { diet: "nonveg" } }
  ]) {
    assert.equal(previewOrderInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }

  const valid = { confirmationId: previewId(), approved: true, idempotencyKey: "checkout-key-1" };
  assert.deepEqual(placeOrderInputSchema.parse(valid), valid);
  for (const bad of [
    { confirmationId: previewId(), approved: false, idempotencyKey: "checkout-key-1" },
    { confirmationId: previewId(), idempotencyKey: "checkout-key-1" },
    { confirmationId: previewId(), approved: true },
    { approved: true, idempotencyKey: "checkout-key-1" },
    { ...valid, userId: "other-user" },
    { ...valid, accountId: "other-user" },
    { ...valid, savedProfile: { diet: "nonveg" } },
    { ...valid, totalRupees: "1.00" },
    { ...valid, totalPaise: 1 },
    { ...valid, confirmationsNeeded: 1 },
    { ...valid, secondApprovalId: 123 }
  ]) {
    assert.equal(placeOrderInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
  assert.equal(previewOrderOutputSchema.safeParse({}).success, false);
  assert.equal(placeOrderOutputSchema.safeParse({}).success, false);
});

test("empty cart preview is rejected and creates no preview or order", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });

  await withClient(store, token, async client => {
    for (const args of [{}, { cartVersion: 0 }]) {
      const text = expectFailure(await call(client, "preview_order", args), "EMPTY_CART");
      assert.match(text, /Add a dish/);
      assert.ok(!text.includes("ord_"));
    }
    assert.equal(ordersForStore(store).length, 0);
  });
});

test("preview_order freezes items, rupee prices, ETA, address and 10-minute expiry without placing an order", async () => {
  const { store, clock } = createMemoryStore();
  const token = await issueEvalToken(store, {
    city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
  });

  await withClient(store, token, async client => {
    await addDish(client, "D0001");
    await addDish(client, "D0005", 2);
    const cart = (await call(client, "view_cart", {})).structuredContent as { version: number };
    assert.equal(cart.version, 2);

    const preview = await previewOrder(client, { cartVersion: 2 });
    assert.match(preview.confirmationId, /^ord_[\w-]{43}$/);
    assert.equal(preview.expiresAt, new Date(clock.now.getTime() + previewLifetimeMs).toISOString());
    assert.equal(preview.expiresAt, "2026-12-23T12:10:00.000Z");
    assert.deepEqual(preview, {
      ok: true,
      currency: "INR",
      state: "preview",
      confirmationId: preview.confirmationId,
      expiresAt: "2026-12-23T12:10:00.000Z",
      cartVersion: 2,
      restaurant: { restaurantId: "R001", name: "Dosa Corner" },
      items: [
        { dishId: "D0001", name: "Masala Dosa", kind: "veg", quantity: 1, unitRupees: "272.00", lineRupees: "272.00" },
        { dishId: "D0005", name: "Jain Idli", kind: "veg", quantity: 2, unitRupees: "150.00", lineRupees: "300.00" }
      ],
      totalRupees: "572.00",
      etaMinutes: 10,
      confirmationsNeeded: 1,
      deliveryAddress: "Bengaluru demo delivery point",
      deliveryCity: "Bengaluru"
    });
    assert.ok(!("totalPaise" in preview));
    assert.ok(!("unitPaise" in preview.items[0]));

    const result = await call(client, "preview_order", { cartVersion: 2 });
    const text = textOf(result);
    assert.match(text, /Order preview for Dosa Corner \(R001\)/);
    assert.match(text, /Total: ₹572\.00 INR/);
    assert.match(text, /Approval: this total is ₹2,000 or less and needs 1 explicit approval/);
    assert.match(text, /only a preview\. No order has been placed/i);

    const second = expectPreview(result);
    assert.notEqual(second.confirmationId, preview.confirmationId);
    assert.equal(ordersForStore(store).length, 0);

    // A stale expected cart version is rejected without creating a preview.
    const stale = expectFailure(await call(client, "preview_order", { cartVersion: 1 }), "STALE_PREVIEW");
    assert.match(stale, /changed/i);

    // The cart itself is untouched by previews.
    const after = (await call(client, "view_cart", {})).structuredContent as { version: number; itemCount: number };
    assert.equal(after.version, 2);
    assert.equal(after.itemCount, 3);
  });
});

test("preview ownership, malformed tokens and the 10-minute expiry are enforced", async () => {
  const { store, clock } = createMemoryStore();
  const base = clock.now.getTime();
  const tokenA = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const tokenB = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const tokenC = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });

  const previewA = await withClient(store, tokenA, async client => {
    await addDish(client, "D0001");
    return previewOrder(client);
  });

  await withClient(store, tokenB, async client => {
    await addDish(client, "D0001");
    const text = expectFailure(await call(client, "place_order", {
      confirmationId: previewA.confirmationId, approved: true, idempotencyKey: orderKey()
    }), "INVALID_CONFIRMATION");
    assert.match(text, /Request a new preview/);
    assert.equal(ordersForStore(store).length, 0);
  });

  // Malformed confirmation, key and second approval shapes return INVALID_INPUT; missing approval fails schema validation.
  await withClient(store, tokenA, async client => {
    const key = orderKey();
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: "ord_short", approved: true, idempotencyKey: key
    }), "INVALID_INPUT"), /confirmationId/);
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: previewA.confirmationId, approved: true, idempotencyKey: "short"
    }), "INVALID_INPUT"), /idempotencyKey/);
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: previewA.confirmationId, approved: true, idempotencyKey: key, secondApprovalId: "not-a-uuid"
    }), "INVALID_INPUT"), /secondApprovalId/);

    for (const args of [
      { confirmationId: previewA.confirmationId, idempotencyKey: key },
      { confirmationId: previewA.confirmationId, approved: false, idempotencyKey: key },
      { confirmationId: previewA.confirmationId, approved: "true", idempotencyKey: key }
    ]) {
      const result = await call(client, "place_order", args);
      assert.equal(result.isError, true);
      assert.match(textOf(result), /Input validation error/i);
      assert.equal(result.structuredContent, undefined);
    }
    assert.equal(ordersForStore(store).length, 0);
  });

  // Exactly ten minutes is expired (exclusive deadline).
  clock.now = new Date(base + previewLifetimeMs);
  await withClient(store, tokenA, async client => {
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: previewA.confirmationId, approved: true, idempotencyKey: orderKey()
    }), "PREVIEW_EXPIRED"), /expired/i);
    assert.equal(ordersForStore(store).length, 0);
    const cart = (await call(client, "view_cart", {})).structuredContent as { itemCount: number };
    assert.equal(cart.itemCount, 1);
  });

  // One millisecond before the deadline still places the order.
  clock.now = new Date(base);
  const previewC = await withClient(store, tokenC, async client => {
    await addDish(client, "D0001");
    return previewOrder(client);
  });
  clock.now = new Date(base + previewLifetimeMs - 1);
  await withClient(store, tokenC, async client => {
    const placed = await placeOrder(client, {
      confirmationId: previewC.confirmationId, approved: true, idempotencyKey: orderKey()
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.order?.totalRupees, "272.00");
  });
  assert.equal(ordersForStore(store).length, 1);
});

test("exactly INR 2000 needs one approval; above INR 2000 needs a distinct second approval", async () => {
  const { store } = createMemoryStore();
  const seed = async (token: string, extras: boolean) => {
    await withClient(store, token, async client => {
      await addDish(client, "D0005", 8); // 8 x 150 = 1200.00
      await addDish(client, "D0016", 2); // 2 x 210 = 420.00
      await addDish(client, "D0017", 2); // 2 x 190 = 380.00 -> 2000.00 exactly
      if (extras) await addDish(client, "D0005"); // +150 -> 2150.00
    });
  };

  const exactToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 3000 });
  await seed(exactToken, false);
  await withClient(store, exactToken, async client => {
    const preview = await previewOrder(client);
    assert.equal(preview.totalRupees, "2000.00");
    assert.equal(preview.confirmationsNeeded, 1);
    assert.equal(preview.etaMinutes, 8);
    const key = orderKey();
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.replayed, false);
    assert.equal(placed.order?.totalRupees, "2000.00");
    assert.equal(placed.order?.status, "PLACED");
    assert.equal(placed.secondApprovalId, null);
    const cart = (await call(client, "view_cart", {})).structuredContent as { empty: boolean; version: number };
    assert.equal(cart.empty, true);
    assert.equal(cart.version, 4); // three adds made version 3; placement cleared it at version 4
  });

  const largeToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 3000 });
  await seed(largeToken, true);
  await withClient(store, largeToken, async client => {
    const preview = await previewOrder(client);
    assert.equal(preview.totalRupees, "2150.00");
    assert.equal(preview.confirmationsNeeded, 2);
    assert.match(textOf(await call(client, "preview_order", {})), /needs 2 explicit approvals/);

    const key = orderKey();
    const first = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(first.state, "confirm_again");
    assert.equal(first.replayed, null);
    assert.equal(first.order, null);
    assert.match(first.secondApprovalId ?? "", /^[0-9a-f-]{36}$/);
    assert.match(textOf(await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    })), /second approval|no order has been placed/i);
    assert.equal(ordersForStore(store).length, 1); // only the exact-2000 order exists so far
    const mid = (await call(client, "view_cart", {})).structuredContent as { itemCount: number; version: number };
    assert.equal(mid.itemCount, 13);
    assert.equal(mid.version, 4);

    // Repeating the first request recovers the same second-approval prompt and still places nothing.
    const repeat = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(repeat.state, "confirm_again");
    assert.equal(repeat.secondApprovalId, first.secondApprovalId);
    assert.equal(ordersForStore(store).length, 1);

    // A different key or a wrong second approval cannot place the order.
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(),
      secondApprovalId: first.secondApprovalId!
    }), "KEY_CONFLICT"), /original checkout key/i);
    expectFailure(await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key,
      secondApprovalId: randomUUID()
    }), "INVALID_APPROVAL");
    assert.equal(ordersForStore(store).length, 1);

    // The second explicit approval with the same preview and key places exactly one order.
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key,
      secondApprovalId: first.secondApprovalId
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.replayed, false);
    assert.equal(placed.order?.totalRupees, "2150.00");
    assert.equal(placed.order?.etaMinutes, 8);
    assert.equal(placed.secondApprovalId, null);
    assert.equal(ordersForStore(store).length, 2);
    const empty = (await call(client, "view_cart", {})).structuredContent as { empty: boolean; version: number };
    assert.equal(empty.empty, true);
    assert.equal(empty.version, 5);
  });

  // Supplying a second approval on the first call is rejected before any approval is recorded.
  const earlyToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 3000 });
  await seed(earlyToken, true);
  await withClient(store, earlyToken, async client => {
    const preview = await previewOrder(client);
    expectFailure(await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(),
      secondApprovalId: randomUUID()
    }), "INVALID_APPROVAL");
    assert.equal(ordersForStore(store).length, 2);
  });
});

test("placement creates one order, clears the cart, replays the same receipt and replays after expiry", async () => {
  const { store, clock } = createMemoryStore();
  const token = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000 });
  const key = orderKey();

  let preview: PreviewOutput;
  await withClient(store, token, async client => {
    await addDish(client, "D0001");
    preview = await previewOrder(client);
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.deepEqual(placed, {
      ok: true,
      currency: "INR",
      state: "placed",
      replayed: false,
      order: {
        orderId: placed.order!.orderId,
        status: "PLACED",
        totalRupees: "272.00",
        etaMinutes: 10,
        placedAt: clock.now.toISOString(),
        deliveryCity: "Bengaluru",
        deliveryAddress: "Bengaluru demo delivery point"
      },
      secondApprovalId: null
    });
    assert.match(placed.order!.orderId, /^[0-9a-f-]{36}$/);
    assert.ok(!JSON.stringify(placed).includes(preview.confirmationId));

    const result = await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    const text = textOf(result);
    assert.match(text, /replayed from the original request/i);
    assert.match(text, /No real payment or delivery/i);
    const replay = expectPlace(result);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.order, placed.order);

    const cart = (await call(client, "view_cart", {})).structuredContent as {
      empty: boolean; version: number; items: unknown[]; totalRupees: string; budgetRupees: string;
    };
    assert.equal(cart.empty, true);
    assert.equal(cart.version, 2);
    assert.deepEqual(cart.items, []);
    assert.equal(cart.totalRupees, "0.00");
    assert.equal(cart.budgetRupees, "1000.00");
  });

  assert.equal(ordersForStore(store).length, 1);
  const order = ordersForStore(store)[0];
  assert.equal(order.restaurantId, "R001");
  assert.equal(order.totalPaise, 27200);
  assert.deepEqual(order.items, [
    { dishId: "D0001", dishName: "Masala Dosa", unitPricePaise: 27200, quantity: 1 }
  ]);
  assert.ok(!JSON.stringify(order).includes(preview!.confirmationId));
  assert.ok(!JSON.stringify(order).includes(token));

  // A successful order still replays after the preview's original expiry.
  clock.now = new Date(clock.now.getTime() + previewLifetimeMs + 60_000);
  await withClient(store, token, async client => {
    const late = await placeOrder(client, {
      confirmationId: preview!.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(late.replayed, true);
    assert.equal(late.order?.orderId, order.id);
    assert.equal(late.order?.placedAt, order.placedAt);

    // A consumed preview cannot be used with another key or an unexpected second approval.
    expectFailure(await call(client, "place_order", {
      confirmationId: preview!.confirmationId, approved: true, idempotencyKey: orderKey()
    }), "KEY_CONFLICT");
    expectFailure(await call(client, "place_order", {
      confirmationId: preview!.confirmationId, approved: true, idempotencyKey: key,
      secondApprovalId: randomUUID()
    }), "ALREADY_USED");
  });
  assert.equal(ordersForStore(store).length, 1);
});

test("idempotency keys are scoped per user, rejected for a different preview, and concurrent identical calls create one order", async () => {
  const { store } = createMemoryStore();
  const firstToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const secondToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const key = orderKey();

  await withClient(store, firstToken, async client => {
    await addDish(client, "D0001");
    const preview = await previewOrder(client);
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(placed.state, "placed");

    // A new preview and cart cannot reuse the old key.
    await addDish(client, "D0001");
    const nextPreview = await previewOrder(client);
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: nextPreview.confirmationId, approved: true, idempotencyKey: key
    }), "KEY_CONFLICT"), /new checkout key/i);
    const cart = (await call(client, "view_cart", {})).structuredContent as { itemCount: number; version: number };
    assert.equal(cart.itemCount, 1);
    assert.equal(cart.version, 3); // placement cleared the cart at version 2; the new add made version 3

    const key2 = orderKey();
    const second = await placeOrder(client, {
      confirmationId: nextPreview.confirmationId, approved: true, idempotencyKey: key2
    });
    assert.notEqual(second.order?.orderId, placed.order?.orderId);
  });
  assert.equal(ordersForStore(store).length, 2);

  // The same key is independent for another authenticated user.
  await withClient(store, secondToken, async client => {
    await addDish(client, "D0005");
    const preview = await previewOrder(client);
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.replayed, false);
  });
  assert.equal(ordersForStore(store).length, 3);

  // Two concurrent requests with the same account, preview and key create one order.
  const concurrentToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  let preview: PreviewOutput;
  await withClient(store, concurrentToken, async client => {
    await addDish(client, "D0001");
    preview = await previewOrder(client);
  });
  const concurrentKey = orderKey();
  const args = { confirmationId: preview!.confirmationId, approved: true, idempotencyKey: concurrentKey };
  const firstClient = await connectClient(store, concurrentToken);
  const secondClient = await connectClient(store, concurrentToken);
  try {
    await Promise.all([firstClient.client.listTools(), secondClient.client.listTools()]);
    const [a, b] = await Promise.all([
      firstClient.client.callTool({ name: "place_order", arguments: args }) as Promise<ToolResult>,
      secondClient.client.callTool({ name: "place_order", arguments: args }) as Promise<ToolResult>
    ]);
    const outputs = [expectPlace(a), expectPlace(b)];
    assert.deepEqual(outputs.map(o => o.replayed).sort(), [false, true]);
    assert.equal(outputs[0].order?.orderId, outputs[1].order?.orderId);
    assert.equal(outputs[0].state, "placed");
  } finally {
    await firstClient.transport.close();
    await firstClient.client.close();
    await secondClient.transport.close();
    await secondClient.client.close();
  }
  assert.equal(ordersForStore(store).length, 4);
  assert.equal(ordersForStore(store).filter(order => order.previewId === ordersForStore(store).at(-1)!.previewId).length, 1);
});

test("cart changes after preview produce STALE_PREVIEW and failed placement leaves the cart untouched", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const key = orderKey();

  await withClient(store, token, async client => {
    await addDish(client, "D0001");
    const preview = await previewOrder(client);
    await addDish(client, "D0001");
    const before = (await call(client, "view_cart", {})).structuredContent as {
      version: number; itemCount: number; totalRupees: string;
    };
    assert.equal(before.version, 2);
    assert.equal(before.itemCount, 2);
    assert.match(expectFailure(await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    }), "STALE_PREVIEW"), /changed/i);
    const after = (await call(client, "view_cart", {})).structuredContent;
    assert.deepEqual(after, before);
    assert.equal(ordersForStore(store).length, 0);
  });

  // A malformed placement attempt does not consume the preview; a valid retry then places it.
  const otherToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  await withClient(store, otherToken, async client => {
    await addDish(client, "D0001");
    const preview = await previewOrder(client);
    expectFailure(await call(client, "place_order", {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: "short"
    }), "INVALID_INPUT");
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey()
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.replayed, false);
  });
  assert.equal(ordersForStore(store).length, 1);
});

test("profile edits after preview invalidate placement and recheck diet, allergen, budget and ETA rules", async () => {
  const { store, users } = createMemoryStore();
  const cases: {
    email: string;
    dishId: string;
    change: (profile: { city: string; deliveryAddress: string; diet: string; allergens: string[]; budgetPaise: number; maxDeliveryMinutes: number | null }) => object;
    code: string;
  }[] = [
    { email: "address@example.test", dishId: "D0001", change: p => ({ ...p, deliveryAddress: "New Street 9" }), code: "STALE_PREVIEW" },
    { email: "diet@example.test", dishId: "D0001", change: p => ({ ...p, diet: "jain" }), code: "DIET" },
    { email: "allergen@example.test", dishId: "D0002", change: p => ({ ...p, allergens: ["peanut", "dairy"] }), code: "ALLERGEN" },
    { email: "budget@example.test", dishId: "D0001", change: p => ({ ...p, budgetPaise: 20000 }), code: "OVER_BUDGET" },
    { email: "eta@example.test", dishId: "D0001", change: p => ({ ...p, maxDeliveryMinutes: 5 }), code: "TOO_SLOW" }
  ];

  for (const item of cases) {
    const { pat } = await signupPersonalToken(store, item.email, {
      city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 1000
    });
    await withClient(store, pat, async client => {
      await addDish(client, item.dishId);
      const preview = await previewOrder(client);
      const before = (await call(client, "view_cart", {})).structuredContent as { version: number; itemCount: number };
      const current = users.get(item.email)!.profile;
      await store.update(item.email, item.change(current as never) as never);
      const text = expectFailure(await call(client, "place_order", {
        confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey()
      }), item.code);
      assert.match(text, /Error \[/, item.code);
      const after = (await call(client, "view_cart", {})).structuredContent as {
        version: number; itemCount: number; problem: { code: string } | null;
      };
      assert.equal(after.version, before.version, item.code);
      assert.equal(after.itemCount, before.itemCount, item.code);
      if (item.code === "STALE_PREVIEW") assert.equal(after.problem, null);
      else assert.equal(after.problem?.code, item.code);
    });
  }
  assert.equal(ordersForStore(store).length, 0);
});

test("restaurant closure and menu price changes after preview block placement until state matches again", async () => {
  const { store } = createMemoryStore();
  const restaurant = toolCatalogue.restaurants.get("R001")!;
  const dish = toolCatalogue.dishes.get("D0001")!;
  const closedToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const priceToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });

  await withClient(store, closedToken, async client => {
    await addDish(client, "D0001");
    const preview = await previewOrder(client);
    const key = orderKey();
    restaurant.open = false;
    try {
      assert.match(expectFailure(await call(client, "place_order", {
        confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
      }), "CLOSED"), /closed/i);
      assert.equal(ordersForStore(store).length, 0);
      const cart = (await call(client, "view_cart", {})).structuredContent as { problem: { code: string } | null; itemCount: number };
      assert.equal(cart.problem?.code, "CLOSED");
      assert.equal(cart.itemCount, 1);
    } finally {
      restaurant.open = true;
    }
    // A failed placement leaves the unconsumed preview usable once the restaurant is open again.
    const placed = await placeOrder(client, {
      confirmationId: preview.confirmationId, approved: true, idempotencyKey: key
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.replayed, false);
  });

  await withClient(store, priceToken, async client => {
    await addDish(client, "D0001");
    const preview = await previewOrder(client);
    dish.pricePaise = 28_000;
    try {
      assert.match(expectFailure(await call(client, "place_order", {
        confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey()
      }), "STALE_PREVIEW"), /changed/i);
    } finally {
      dish.pricePaise = 27_200;
    }
    assert.equal(ordersForStore(store).length, 1);
    const cart = (await call(client, "view_cart", {})).structuredContent as { itemCount: number };
    assert.equal(cart.itemCount, 1);
  });
});

test("REST preview and MCP placement share previews and orders in both directions", async () => {
  const { store } = createMemoryStore();
  const firstToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const secondToken = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: [], budget: 1000 });
  const checkout = checkoutForStore(store);

  const rest = async (token: string, type: "preview" | "place", body: object) => {
    const response = await handleCheckout(new Request(testOrigin + "/api/orders/" + type, {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(body)
    }), type, store, checkout);
    return { status: response.status, data: await response.json() };
  };

  // REST preview -> MCP placement -> REST retry returns the same order as a replay.
  await withClient(store, firstToken, async client => {
    await addDish(client, "D0001");
    const restPreview = await rest(firstToken, "preview", {});
    assert.equal(restPreview.status, 200);
    assert.equal(restPreview.data.state, "preview");
    const key = orderKey();
    const placed = await placeOrder(client, {
      confirmationId: restPreview.data.preview.confirmationId,
      approved: true,
      idempotencyKey: key
    });
    assert.equal(placed.state, "placed");
    assert.equal(placed.replayed, false);
    assert.equal(placed.order?.totalRupees, "272.00");
    const restRetry = await rest(firstToken, "place", {
      confirmationId: restPreview.data.preview.confirmationId,
      approved: true,
      idempotencyKey: key
    });
    assert.equal(restRetry.status, 200);
    assert.equal(restRetry.data.state, "placed");
    assert.equal(restRetry.data.replayed, true);
    assert.equal(restRetry.data.order.id, placed.order?.orderId);
    assert.equal(restRetry.data.order.totalPaise, 27200);
    assert.equal(restRetry.data.order.deliveryAddress, "Bengaluru demo delivery point");
  });

  // MCP preview -> REST placement -> MCP retry returns the same order as a replay.
  await withClient(store, secondToken, async client => {
    await addDish(client, "D0005", 2);
    const preview = await previewOrder(client);
    const key = orderKey();
    const restPlaced = await rest(secondToken, "place", {
      confirmationId: preview.confirmationId,
      approved: true,
      idempotencyKey: key
    });
    assert.equal(restPlaced.status, 200);
    assert.equal(restPlaced.data.state, "placed");
    assert.equal(restPlaced.data.replayed, false);
    assert.equal(restPlaced.data.order.totalPaise, 30000);
    const replay = await placeOrder(client, {
      confirmationId: preview.confirmationId,
      approved: true,
      idempotencyKey: key
    });
    assert.equal(replay.replayed, true);
    assert.equal(replay.order?.orderId, restPlaced.data.order.id);
    assert.equal(replay.order?.totalRupees, "300.00");
    const cart = (await call(client, "view_cart", {})).structuredContent as { empty: boolean; version: number };
    assert.equal(cart.empty, true);
    assert.equal(cart.version, 2);
  });

  const orders = ordersForStore(store);
  assert.equal(orders.length, 2);
  assert.deepEqual(orders.map(order => order.totalPaise).sort((a, b) => a - b), [27200, 30000]);
  assert.deepEqual(orders.map(order => order.restaurantId), ["R001", "R001"]);
});

test("checkout tools reject bad auth, foreign origins, bypass fields and unsafe service failures", async () => {
  const { store } = createMemoryStore();
  const { pat, patInfo } = await signupPersonalToken(store, "aarav@example.test", {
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

  const validPlace = { confirmationId: previewId(), approved: true, idempotencyKey: "checkout-key-1" };
  for (const result of [
    await rawCall("preview_order", {}),
    await rawCall("place_order", validPlace)
  ]) {
    assert.equal(result.status, 401);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  }

  const unauth = new Client({ name: "unauth-checkout", version: "1.0.0" });
  const unauthTransport = new StreamableHTTPClientTransport(mcpUrl, {
    fetch: (input, init) => handleMcpRequest(new Request(input, init), store, services)
  });
  await assert.rejects(
    () => unauth.connect(unauthTransport),
    err => err instanceof StreamableHTTPError && err.code === 401
  );
  await unauthTransport.close();

  const foreign = await rawCall("preview_order", {}, {
    authorization: "Bearer " + pat, origin: "https://evil.example"
  });
  assert.equal(foreign.status, 403);

  await withClient(store, pat, async client => {
    await addDish(client, "D0001");
    const before = (await call(client, "view_cart", {})).structuredContent as { version: number; itemCount: number };
    for (const args of [
      { cartVersion: before.version, userId: "other-user" },
      { cartVersion: before.version, accountId: "other-user" },
      { cartVersion: before.version, savedProfile: { diet: "nonveg" } },
      { cartVersion: before.version, pricePaise: 1 }
    ]) {
      const result = await call(client, "preview_order", args);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(textOf(result), /Input validation error/i);
      assert.equal(result.structuredContent, undefined);
    }
    const preview = await previewOrder(client);
    for (const args of [
      { confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(), userId: "other-user" },
      { confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(), accountId: "other-user" },
      { confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(), savedProfile: { diet: "nonveg" } },
      { confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(), totalPaise: 1 },
      { confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(), confirmationsNeeded: 1 },
      { confirmationId: preview.confirmationId, approved: true, idempotencyKey: orderKey(), approvalThreshold: 999999 }
    ]) {
      const result = await call(client, "place_order", args);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.match(textOf(result), /Input validation error/i);
      assert.equal(result.structuredContent, undefined);
    }
    assert.deepEqual((await call(client, "view_cart", {})).structuredContent, before);
  });
  assert.equal(ordersForStore(store).length, 0);

  const secret = new Error("postgresql://user:secret@db.internal:5432/neondb C:\\private\\path");
  const failing: McpServices = {
    ...services,
    checkout: async () => { throw secret; }
  };
  await withClient(store, pat, async client => {
    await client.listTools();
    for (const result of [
      await client.callTool({ name: "preview_order", arguments: {} }) as ToolResult,
      await client.callTool({ name: "place_order", arguments: validPlace }) as ToolResult
    ]) {
      const text = expectFailure(result, "CHECKOUT_UNAVAILABLE");
      assert.match(text, /Retry the same request/i);
      assert.doesNotMatch(text, /postgresql|secret|db\.internal|5432|neondb|private|path|stack/i);
    }
  }, failing);

  assert.equal(await store.revokePersonal("aarav@example.test", patInfo.id), true);
  const revoked = await rawCall("preview_order", {}, { authorization: "Bearer " + pat });
  assert.equal(revoked.status, 401);
});
