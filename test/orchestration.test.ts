import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleAccount } from "../src/auth/handlers.ts";
import { digest } from "../src/auth/credentials.ts";
import { handleChat, MAX_LLM_CALLS, MAX_TOOL_STEPS, type ChatDeps } from "../src/chat/handler.ts";
import { createMemoryConversationStore, type ConversationStore, type LastSearchDish } from "../src/chat/conversations.ts";
import { McpClientError, type McpClient } from "../src/mcp/client.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import { sanitizeForwardArgs, hasExplicitCartMutationRequest, parseQuantityEdit } from "../src/chat/orchestration.ts";
import { cartForStore, checkoutForStore, createMemoryStore, ordersForStore, servicesFor } from "./mcp-fixture.ts";

const ORIGIN = "https://example.test";
const ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: "sk-or-v1-TEST-KEY-00000000000000000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: "http://127.0.0.1:3000/mcp"
};

const D0001: LastSearchDish = { restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0001", dishName: "Masala Dosa", priceRupees: "272.00", etaMinutes: 10 };
const D0004: LastSearchDish = { restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0004", dishName: "Chicken Dosa", priceRupees: "350.00", etaMinutes: 14 };
const D0005: LastSearchDish = { restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0005", dishName: "Jain Idli", priceRupees: "150.00", etaMinutes: 10 };
const D0006: LastSearchDish = { restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0006", dishName: "Peanut Chutney Dosa", priceRupees: "250.00", etaMinutes: 10 };
const D0007: LastSearchDish = { restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0007", dishName: "Mystery Dosa", priceRupees: "180.00", etaMinutes: 10 };
const D0008: LastSearchDish = { restaurantId: "R002", restaurantName: "Pasta Place", dishId: "D0008", dishName: "Veg Pasta", priceRupees: "300.00", etaMinutes: 17 };
const D0010: LastSearchDish = { restaurantId: "R003", restaurantName: "Closed Cafe", dishId: "D0010", dishName: "Closed Special", priceRupees: "100.00", etaMinutes: 5 };

test("sanitizeForwardArgs drops placeholder optional search filters", () => {
  assert.deepEqual(
    sanitizeForwardArgs("search_restaurants", {
      city: "None",
      cuisine: "None",
      dishName: " null ",
      minSpice: 4,
      diet: "veg",
      allergens: ["peanut"],
      budgetRupees: "300.00",
      maxMinutes: 25,
      customUnsupported: "x"
    }),
    {
      minSpice: 4,
      diet: "veg",
      allergens: ["peanut"],
      budgetRupees: "300.00",
      maxMinutes: 25
    }
  );
  assert.deepEqual(
    sanitizeForwardArgs("search_restaurants", { city: "Bengaluru", cuisine: "South Indian", dishName: "Masala Dosa" }),
    { city: "Bengaluru", cuisine: "South Indian", dishName: "Masala Dosa" }
  );
});

type MockResponse = {
  toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
  content?: string | null;
  reasoning?: string;
  finishReason?: string;
};

function jsonPost(body: object, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + "/api/chat", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

async function signup(
  store: ReturnType<typeof createMemoryStore>["store"],
  email: string,
  profile: { budget?: number; diet?: string; allergens?: string[]; maxDeliveryMinutes?: number } = {}
) {
  const res = await handleAccount(new Request(ORIGIN + "/api/auth/signup", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({
      name: "User",
      email,
      password: "offline test passphrase",
      city: "Bengaluru",
      deliveryAddress: "Bengaluru Gate 1",
      diet: profile.diet ?? "veg",
      allergens: profile.allergens ?? ["peanut"],
      budget: profile.budget ?? 500,
      maxDeliveryMinutes: profile.maxDeliveryMinutes ?? 60
    })
  }), "signup", store);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const { user } = await res.json();
  return { cookie, viewKey: user.viewKey as string, userId: email };
}

function llmSequence(responses: MockResponse[], capture?: unknown[]) {
  let index = 0;
  const fetchImpl: typeof fetch = async (_input, init) => {
    if (capture) capture.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    const message = next.toolCalls && next.toolCalls.length > 0
      ? {
          role: "assistant",
          content: next.content ?? null,
          tool_calls: next.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments) }
          }))
        }
      : {
          role: "assistant",
          content: next.content === undefined ? "done" : next.content,
          ...(next.reasoning ? { reasoning: next.reasoning } : {})
        };
    return Response.json({
      id: "chat-1",
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ index: 0, message, finish_reason: next.finishReason ?? (next.toolCalls ? "tool_calls" : "stop") }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    });
  };
  return fetchImpl;
}

type CallLogEntry = { name: string; args: Record<string, unknown> };

function realMcpFactory(
  store: ReturnType<typeof createMemoryStore>["store"],
  callLog: CallLogEntry[],
  hooks: { fault?: (name: string, args: Record<string, unknown>) => void; onToken?: (token: string) => void; onClose?: () => void } = {}
) {
  const services = servicesFor(store);
  return (options: { url: string | URL; token: string; timeoutMs?: number; fetchImpl?: typeof fetch }): McpClient => {
    hooks.onToken?.(options.token);
    const client = new Client({ name: "chat-orchestration-test", version: "1.0.0" });
    const url = options.url instanceof URL ? options.url : new URL(options.url);
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: "Bearer " + options.token } },
      fetch: async (input, init) => {
        const request = new Request(input, init);
        return handleMcpRequest(request, store, services);
      }
    });
    let closed = false;
    return {
      connect: async () => { await client.connect(transport); },
      listTools: async () => (await client.listTools()).tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? "",
        inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>
      })),
      callTool: async (name, args, signal) => {
        callLog.push({ name, args: { ...args } });
        hooks.fault?.(name, args);
        return (await client.callTool({ name, arguments: args }, undefined, signal ? { signal } : undefined)) as never;
      },
      close: async () => {
        if (closed) return;
        closed = true;
        hooks.onClose?.();
        try { await transport.close(); } catch { /* cleanup */ }
        try { await client.close(); } catch { /* cleanup */ }
      }
    };
  };
}

type RunOptions = {
  store: ReturnType<typeof createMemoryStore>["store"];
  convStore?: ConversationStore;
  auth: { cookie: string; viewKey: string };
  message: string;
  conversationId?: string;
  responses: MockResponse[];
  hooks?: { fault?: (name: string, args: Record<string, unknown>) => void; onToken?: (token: string) => void; onClose?: () => void };
  deps?: Partial<ChatDeps>;
};

async function runChat(options: RunOptions) {
  const callLog: CallLogEntry[] = [];
  const capture: unknown[] = [];
  const convStore = options.convStore ?? createMemoryConversationStore();
  const res = await handleChat(jsonPost({
    message: options.message,
    ...(options.conversationId ? { conversationId: options.conversationId } : {})
  }, { cookie: options.auth.cookie, "x-twiggy-view": options.auth.viewKey }), {
    store: options.store,
    conversationStore: convStore,
    env: ENV,
    fetchImpl: llmSequence(options.responses, capture),
    createMcpClient: realMcpFactory(options.store, callLog, options.hooks),
    ...options.deps
  });
  const body = await res.json();
  return { res, body, callLog, capture, convStore };
}

async function cartOf(store: ReturnType<typeof createMemoryStore>["store"], userId: string) {
  return (await cartForStore(store)(userId, { type: "read" })).cart;
}

test("orchestration: six tools are exposed and blocked placement tools never reach MCP", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "blocked@example.test");
  const confirmationId = "ord_" + "a".repeat(43);
  const result = await runChat({
    store, auth, message: "Place and cancel my order.",
    responses: [
      { toolCalls: [
        { id: "c1", name: "place_order", arguments: { confirmationId, approved: true, idempotencyKey: randomUUID() } },
        { id: "c2", name: "cancel_order", arguments: { orderId: randomUUID(), confirmed: true } }
      ] },
      { content: "Order placement and cancellation are not allowed." }
    ]
  });
  assert.equal(result.res.status, 200);
  const request = result.capture[0] as { tools: { function: { name: string } }[] };
  assert.deepEqual(request.tools.map((tool) => tool.function.name).sort(), [
    "add_to_cart", "get_menu", "preview_order", "search_restaurants", "track_order", "view_cart"
  ].sort());
  assert.deepEqual(result.callLog, []);
  assert.ok(result.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("TOOL_NOT_PERMITTED")));
  assert.ok(!JSON.stringify(result.body).includes(confirmationId));
});

test("orchestration: recommendation does not add to cart", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "recommend@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Recommend a spicy dish for me.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "I recommend Masala Dosa." }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.deepEqual(result.callLog, []);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 0);
  assert.match(result.body.reply, /only when you explicitly ask/i);
  assert.equal(result.body.cart, null);
});

test("orchestration: explicit add forwards active constraints and returns actual cart totals", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "add@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001, D0005] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id,
    message: "Add one Masala Dosa to my cart under 300 rupees without peanuts and within 10 minutes.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1, city: "Pune", cuisine: "Italian", userId: "other" } }] },
      { toolCalls: [{ id: "c2", name: "view_cart", arguments: {} }] },
      { content: "Added one Masala Dosa." }
    ]
  });
  assert.equal(result.res.status, 200);
  const add = result.callLog.find((entry) => entry.name === "add_to_cart");
  assert.ok(add);
  assert.equal(add!.args.dishId, "D0001");
  assert.equal(add!.args.quantity, 1);
  assert.equal(add!.args.diet, "veg");
  assert.ok(Array.isArray(add!.args.allergens) && (add!.args.allergens as string[]).includes("peanut"));
  assert.equal(add!.args.budgetRupees, "300.00");
  assert.equal(add!.args.budgetMode, "under");
  assert.equal(add!.args.maxMinutes, 10);
  assert.equal("city" in add!.args, false);
  assert.equal("cuisine" in add!.args, false);
  assert.equal("userId" in add!.args, false);
  assert.equal(result.callLog.filter((entry) => entry.name === "view_cart").length, 1);
  assert.equal(result.body.cart.version, 1);
  assert.equal(result.body.cart.totalRupees, "272.00");
  assert.equal(result.body.cart.items[0].quantity, 1);
  assert.equal(result.body.cart.remainingRupees, "27.99");
  assert.equal((await cartOf(store, auth.userId)).totalPaise, 27_200);
  assert.ok(result.body.events.some((event: { type: string }) => event.type === "tool_started"));
  assert.ok(result.body.events.some((event: { type: string }) => event.type === "tool_completed"));
  assert.ok(result.body.events.some((event: { type: string }) => event.type === "assistant_completed"));
});

test("orchestration: search forwards deterministic message constraints and cannot be widened", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "search-forward@example.test");
  const result = await runChat({
    store, auth,
    message: "Find vegetarian food under 300 rupees without peanuts within 10 minutes.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {
        diet: "nonveg", allergens: [], budgetRupees: 9999, budgetMode: "upTo", maxMinutes: 1440
      } }] },
      { content: "Search finished." }
    ]
  });
  assert.equal(result.res.status, 200);
  const search = result.callLog.find((entry) => entry.name === "search_restaurants");
  assert.ok(search);
  assert.equal(search!.args.diet, "veg");
  assert.ok(Array.isArray(search!.args.allergens) && (search!.args.allergens as string[]).includes("peanut"));
  assert.equal(search!.args.budgetRupees, "300.00");
  assert.equal(search!.args.budgetMode, "under");
  assert.equal(search!.args.maxMinutes, 10);
  assert.doesNotMatch(result.body.toolResults[0].summary, /D0008|D0004|D0006/);
});

test("orchestration: ordinal selection and quantity use previous search results", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "ordinal@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001, D0005] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add two of the second option.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added two Jain Idli." }
    ]
  });
  assert.equal(result.res.status, 200);
  const add = result.callLog.find((entry) => entry.name === "add_to_cart");
  assert.ok(add);
  assert.equal(add!.args.dishId, "D0005");
  assert.equal(add!.args.quantity, 2);
  assert.equal(result.body.cart.totalRupees, "300.00");
  assert.equal(result.body.cart.items[0].quantity, 2);
});

test("orchestration: ambiguous dish and missing quantity ask for clarification", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "ambiguous@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [] });
  const unknown = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add one of that dish to my cart.",
    responses: [{ toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] }]
  });
  assert.equal(unknown.res.status, 200);
  assert.deepEqual(unknown.callLog, []);
  assert.match(unknown.body.reply, /could not match that dish/i);
  assert.ok(unknown.body.clarification);
  assert.ok(unknown.body.events.some((event: { type: string }) => event.type === "clarification_required"));

  const convStore2 = createMemoryConversationStore();
  const seed2 = await convStore2.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const quantity = await runChat({
    store, convStore: convStore2, auth, conversationId: seed2.id, message: "Add Masala Dosa to my cart.",
    responses: [{ toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] }]
  });
  assert.equal(quantity.res.status, 200);
  assert.deepEqual(quantity.callLog, []);
  assert.match(quantity.body.reply, /How many servings/i);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 0);
});

test("orchestration: strict under excludes exactly 300 while upTo includes it", async () => {
  const first = createMemoryStore();
  const authUnder = await signup(first.store, "under@example.test");
  const convUnder = createMemoryConversationStore();
  const seedUnder = await convUnder.create(authUnder.userId, { intent: {}, lastSearch: [D0008] });
  const under = await runChat({
    store: first.store, convStore: convUnder, auth: authUnder, conversationId: seedUnder.id,
    message: "Add one Veg Pasta to my cart under 300 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0008", quantity: 1 } }] },
      { content: "Could not add the pasta." }
    ]
  });
  const underAdd = under.callLog.find((entry) => entry.name === "add_to_cart");
  assert.equal(underAdd?.args.budgetRupees, "300.00");
  assert.equal(underAdd?.args.budgetMode, "under");
  assert.ok(under.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("OVER_BUDGET")));
  assert.equal((await cartOf(first.store, authUnder.userId)).itemCount, 0);

  const second = createMemoryStore();
  const authUp = await signup(second.store, "upto@example.test");
  const convUp = createMemoryConversationStore();
  const seedUp = await convUp.create(authUp.userId, { intent: {}, lastSearch: [D0008] });
  const upTo = await runChat({
    store: second.store, convStore: convUp, auth: authUp, conversationId: seedUp.id,
    message: "Add one Veg Pasta to my cart up to 300 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0008", quantity: 1 } }] },
      { content: "Added the pasta." }
    ]
  });
  const upToAdd = upTo.callLog.find((entry) => entry.name === "add_to_cart");
  assert.equal(upToAdd?.args.budgetMode, "upTo");
  assert.equal(upToAdd?.args.budgetRupees, "300.00");
  assert.equal(upTo.body.cart.totalRupees, "300.00");
  assert.equal(upTo.body.cart.remainingRupees, "0.00");
});

test("orchestration: saved profile restrictions and unsafe dishes remain authoritative", async () => {
  const cases: [LastSearchDish, string, string][] = [
    [D0004, "Add one Chicken Dosa to my cart.", "DIET"],
    [D0006, "Add one Peanut Chutney Dosa to my cart.", "ALLERGEN"],
    [D0007, "Add one Mystery Dosa to my cart.", "MISSING_ALLERGEN_DATA"],
    [D0010, "Add one Closed Special to my cart.", "CLOSED"]
  ];
  for (const [dish, message, code] of cases) {
    const { store } = createMemoryStore();
    const auth = await signup(store, `safety-${dish.dishId.toLowerCase()}@example.test`);
    const convStore = createMemoryConversationStore();
    const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [dish] });
    const result = await runChat({
      store, convStore, auth, conversationId: seed.id, message,
      responses: [
        { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: {
          dishId: dish.dishId, quantity: 1, diet: "nonveg", allergens: [],
          budgetRupees: 9999, budgetMode: "upTo", maxMinutes: 1440
        } }] },
        { content: "The dish could not be added." }
      ]
    });
    const add = result.callLog.find((entry) => entry.name === "add_to_cart");
    assert.ok(add, code + " must reach the real cart safety check");
    assert.equal(add!.args.diet, "veg");
    assert.ok(Array.isArray(add!.args.allergens) && (add!.args.allergens as string[]).includes("peanut"));
    assert.equal(add!.args.budgetRupees, "500.00");
    assert.equal(add!.args.budgetMode, "upTo");
    assert.equal(add!.args.maxMinutes, 60);
    assert.ok(result.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("Error [" + code + "]")), code);
    assert.equal((await cartOf(store, auth.userId)).itemCount, 0);
  }
});

test("orchestration: mixed restaurants are rejected and current cart is kept", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "mixed@example.test", { budget: 1000 });
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001, D0008] });
  const first = await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added Masala Dosa." }
    ]
  });
  assert.equal(first.res.status, 200);
  assert.equal(first.body.cart.restaurant.restaurantId, "R001");
  const second = await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Veg Pasta to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0008", quantity: 1 } }] },
      { content: "Could not add Veg Pasta." }
    ]
  });
  assert.equal(second.res.status, 200);
  assert.ok(second.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("MIXED_RESTAURANTS")));
  const cart = await cartOf(store, auth.userId);
  assert.deepEqual(cart.items.map((item) => [item.dishId, item.quantity]), [["D0001", 1]]);
});

test("orchestration: repeated model add calls do not duplicate the item", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "duplicate@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [
        { id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } },
        { id: "c2", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }
      ] },
      { content: "Added one Masala Dosa." }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.ok(result.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("DUPLICATE_MUTATION")));
  const cart = await cartOf(store, auth.userId);
  assert.equal(cart.itemCount, 1);
  assert.equal(cart.items[0].quantity, 1);
});

test("orchestration: uncertain add is not retried and reconciles with view_cart", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "uncertain@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add one Masala Dosa to my cart.",
    hooks: {
      fault: (name) => {
        if (name === "add_to_cart") throw new McpClientError("MCP_CALL_FAILED", "network down");
      }
    },
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: null }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.equal(result.callLog.filter((entry) => entry.name === "view_cart").length, 1);
  assert.doesNotMatch(result.body.reply, /Added/i);
  assert.equal(result.body.cart.empty, true);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 0);
  assert.ok(result.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("MCP_CALL_FAILED")));
  assert.ok(result.body.events.some((event: { type: string; tool?: string }) => event.type === "tool_failed" && event.tool === "add_to_cart"));
  assert.ok(result.body.events.some((event: { type: string; tool?: string }) => event.type === "tool_completed" && event.tool === "view_cart"));
});

test("orchestration: empty and reasoning-only final responses use deterministic fallback", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "fallback@example.test");
  const result = await runChat({
    store, auth, message: "Find vegetarian food under 300 rupees without peanuts.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: null, reasoning: "hidden reasoning only" }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.match(result.body.reply, /Found/i);
  assert.match(result.body.reply, /Masala Dosa|Jain Idli|Dosa Corner/i);
  assert.ok(result.body.toolResults.some((entry: { tool: string }) => entry.tool === "search_restaurants"));

  const emptyStore = createMemoryStore();
  const emptyAuth = await signup(emptyStore.store, "empty@example.test");
  const empty = await runChat({
    store: emptyStore.store, auth: emptyAuth, message: "Hello",
    responses: [{ content: null, reasoning: "no final text" }]
  });
  assert.equal(empty.res.status, 502);
  assert.equal(empty.body.error.code, "EMPTY_RESPONSE");
});

test("orchestration: fallback after a successful add reports actual cart, not a claim of retry", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "add-fallback@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: null }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.match(result.body.reply, /Cart version 1/);
  assert.match(result.body.reply, /Total: ₹272\.00/);
  assert.equal(result.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
});

test("orchestration: preview is ready, safe and places no order", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "preview@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const added = await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart under 300 rupees within 10 minutes.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added Masala Dosa." }
    ]
  });
  assert.equal(added.res.status, 200);
  const preview = await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Preview my order for checkout.",
    responses: [
      { toolCalls: [{ id: "c1", name: "preview_order", arguments: {} }] },
      { content: "Your preview is ready." }
    ]
  });
  assert.equal(preview.res.status, 200);
  assert.equal(ordersForStore(store).length, 0);
  assert.equal(preview.body.preview.readyForApproval, true);
  assert.equal(preview.body.preview.totalRupees, "272.00");
  assert.equal(preview.body.preview.confirmationsNeeded, 1);
  const previewCall = preview.callLog.find((entry) => entry.name === "preview_order");
  assert.ok(previewCall);
  assert.equal(previewCall!.args.cartVersion, 1);
  const serialized = JSON.stringify(preview.body);
  assert.doesNotMatch(serialized, /ord_/);
  assert.doesNotMatch(serialized, /confirmationId/i);
  assert.doesNotMatch(serialized, /deliveryAddress/i);
  assert.doesNotMatch(serialized, /Bengaluru Gate 1/);
  const conversationRecord = await convStore.get(auth.userId, conversation.id);
  assert.ok(conversationRecord);
  const stored = JSON.stringify(conversationRecord!.messages);
  assert.doesNotMatch(stored, /ord_/);
  assert.doesNotMatch(stored, /Bengaluru Gate 1/);
  assert.ok(preview.body.events.some((event: { type: string }) => event.type === "preview_ready"));
});

test("orchestration: preview constraint mismatch is not ready for approval", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "preview-mismatch@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart under 300 rupees within 10 minutes.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added Masala Dosa." }
    ]
  });
  const preview = await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Preview my order for checkout under 200 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "preview_order", arguments: {} }] },
      { content: "Your preview is ready." }
    ]
  });
  assert.equal(preview.res.status, 200);
  assert.equal(preview.body.preview.readyForApproval, false);
  assert.equal(preview.body.preview.problem.code, "OVER_BUDGET");
  assert.match(preview.body.reply, /could not present the order preview as ready/i);
  assert.equal(ordersForStore(store).length, 0);
});

test("orchestration: preview is not executed automatically after a cart add", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "no-auto-preview@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { toolCalls: [{ id: "c2", name: "preview_order", arguments: {} }] }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.callLog.filter((entry) => entry.name === "preview_order").length, 0);
  assert.match(result.body.reply, /Do you want me to prepare an order preview/i);
  assert.equal(result.body.preview, null);
});

test("orchestration: tracking uses explicit order IDs and enforces ownership", async () => {
  const { store } = createMemoryStore();
  const authA = await signup(store, "track-a@example.test", { budget: 1000 });
  const authB = await signup(store, "track-b@example.test", { budget: 1000 });
  await cartForStore(store)(authA.userId, {
    type: "add", dishId: "D0001", quantity: 1,
    limits: { maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: [] }
  });
  const preview = await checkoutForStore(store)(authA.userId, { type: "preview" });
  assert.equal(preview.state, "preview");
  const placed = await checkoutForStore(store)(authA.userId, {
    type: "place",
    confirmationId: preview.state === "preview" ? preview.preview.confirmationId : "",
    approved: true,
    idempotencyKey: randomUUID()
  });
  assert.equal(placed.state, "placed");
  const orderId = placed.state === "placed" ? placed.order.id : "";

  const own = await runChat({
    store, auth: authA, message: "Track order " + orderId,
    responses: [
      { toolCalls: [{ id: "c1", name: "track_order", arguments: { orderId: randomUUID() } }] },
      { content: "Here is your order." }
    ]
  });
  assert.equal(own.res.status, 200);
  const trackCall = own.callLog.find((entry) => entry.name === "track_order");
  assert.equal(trackCall?.args.orderId, orderId);
  assert.equal(own.body.order.orderId, orderId);
  assert.equal(own.body.order.status, "PLACED");
  assert.equal(own.body.order.restaurant.restaurantId, "R001");
  assert.equal(own.body.order.totalRupees, "272.00");
  assert.ok(Array.isArray(own.body.order.timeline) && own.body.order.timeline.length > 0);

  const foreign = await runChat({
    store, auth: authB, message: "Track order " + orderId,
    responses: [
      { toolCalls: [{ id: "c1", name: "track_order", arguments: { orderId } }] },
      { content: "That order was not found." }
    ]
  });
  assert.equal(foreign.res.status, 200);
  assert.equal(foreign.body.order, null);
  assert.ok(foreign.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("ORDER_NOT_FOUND")));
  assert.doesNotMatch(JSON.stringify(foreign.body.toolResults), /Dosa Corner|272\.00/);

  const invented = await runChat({
    store, auth: authA, message: "Track my order.",
    responses: [
      { toolCalls: [{ id: "c1", name: "track_order", arguments: { orderId } }] }
    ]
  });
  assert.equal(invented.res.status, 200);
  assert.equal(invented.callLog.filter((entry) => entry.name === "track_order").length, 0);
  assert.match(invented.body.reply, /share the order ID/i);
  assert.equal(invented.body.order, null);
});

test("orchestration: delegated credential expiry blocks MCP calls and cleanup revokes", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "credential@example.test");
  const tokens: string[] = [];
  let closes = 0;
  const cleanup = await runChat({
    store, auth, message: "Hello",
    hooks: { onToken: (token) => tokens.push(token), onClose: () => { closes += 1; } },
    responses: [{ content: "Hello." }]
  });
  assert.equal(cleanup.res.status, 200);
  assert.equal(tokens.length, 1);
  assert.equal(closes, 1);
  assert.equal(await store.resolve(digest(tokens[0]), "PERSONAL"), null);

  const expiredConv = createMemoryConversationStore();
  const expired = await runChat({
    store, auth, message: "Find food.",
    convStore: expiredConv,
    deps: {
      now: () => Date.now() + 10_000,
      delegatedCredentialLifetimeMs: 5_000
    },
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: "Could not search." }
    ]
  });
  assert.equal(expired.res.status, 200);
  assert.equal(expired.callLog.filter((entry) => entry.name === "search_restaurants").length, 0);
  assert.ok(expired.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("MCP_CREDENTIAL_EXPIRED")));
});

test("orchestration: conversation update conflict reconciles without repeating a cart mutation", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "concurrency@example.test");
  const base = createMemoryConversationStore();
  const seeded = await base.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  let firstUpdate = true;
  const wrapped: ConversationStore = {
    get: (userId, id) => base.get(userId, id),
    create: (userId, initial) => base.create(userId, initial),
    update: async (userId, id, expectedVersion, patch) => {
      if (firstUpdate) {
        firstUpdate = false;
        await base.update(userId, id, expectedVersion, {
          appendMessages: [{ role: "assistant", content: "concurrent update", createdAt: new Date().toISOString() }]
        });
        return null;
      }
      return base.update(userId, id, expectedVersion, patch);
    }
  };
  const result = await runChat({
    store, convStore: wrapped, auth, conversationId: seeded.id,
    message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added one Masala Dosa." }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 1);
  const loaded = await base.get(auth.userId, seeded.id);
  assert.ok(loaded);
  assert.ok(loaded!.messages.some((message) => message.content.includes("concurrent update")));
  assert.ok(loaded!.messages.some((message) => message.content.includes("Added one Masala Dosa.")));
});

test("orchestration: abort conversation conflict returns authoritative cart without duplicate mutation", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "hard-conflict@example.test");
  const base = createMemoryConversationStore();
  const seeded = await base.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const wrapped: ConversationStore = {
    get: (userId, id) => base.get(userId, id),
    create: (userId, initial) => base.create(userId, initial),
    update: async (userId, id, expectedVersion) => {
      await base.update(userId, id, expectedVersion, {
        appendMessages: [{ role: "assistant", content: "concurrent forever", createdAt: new Date().toISOString() }]
      });
      return null;
    }
  };
  const result = await runChat({
    store, convStore: wrapped, auth, conversationId: seeded.id,
    message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added one Masala Dosa." }
    ]
  });
  assert.equal(result.res.status, 409);
  assert.equal(result.body.error.code, "CONFLICT");
  assert.equal(result.body.cart.totalRupees, "272.00");
  assert.equal(result.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 1);
});

test("orchestration: valid JSON reply wrapper extracts reply and intent update", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "json-wrapper@example.test");
  const result = await runChat({
    store, auth, message: "Find vegetarian food under 300 rupees without peanuts.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: '{"reply": "I found matching dishes.", "intentUpdate": {"minSpice": 4}}' }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.body.reply, "I found matching dishes.");
  assert.equal(result.body.constraints.minSpice, 4);
});

test("orchestration: incomplete JSON reply wrapper falls back to deterministic search summary", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "malformed-wrapper@example.test");
  const result = await runChat({
    store, auth, message: "Find vegetarian food under 300 rupees without peanuts.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: '{"reply": ' }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.match(result.body.reply, /Found/i);
  assert.doesNotMatch(result.body.reply, /\{"reply"/);
  assert.ok(result.body.toolResults.some((entry: { tool: string }) => entry.tool === "search_restaurants"));
});

test("orchestration: truncated response after cart mutation falls back to cart summary", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "truncated-cart@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Add one Masala Dosa to my cart.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: '{"reply": "Added' }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.match(result.body.reply, /Cart version 1/);
  assert.equal(result.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
});

test("orchestration: preview fallback reports no order placed", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "preview-fallback@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart under 300 rupees within 10 minutes.",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 1 } }] },
      { content: "Added Masala Dosa." }
    ]
  });
  const preview = await runChat({
    store, convStore, auth, conversationId: conversation.id,
    message: "Preview my order for checkout.",
    responses: [
      { toolCalls: [{ id: "c1", name: "preview_order", arguments: {} }] },
      { content: null }
    ]
  });
  assert.equal(preview.res.status, 200);
  assert.match(preview.body.reply, /preview|Order preview/i);
  assert.equal(ordersForStore(store).length, 0);
});

test("orchestration: spicy is interpreted as minSpice 3 deterministically", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "spicy@example.test");
  const result = await runChat({
    store, auth, message: "Find spicy vegetarian food under 300 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: "Found spicy food." }
    ]
  });
  assert.equal(result.res.status, 200);
  const search = result.callLog.find((entry) => entry.name === "search_restaurants");
  assert.ok(search);
  assert.equal(search!.args.minSpice, 3);
});

test("orchestration: explicit spice level takes precedence over spicy", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "spice-level@example.test");
  const result = await runChat({
    store, auth, message: "Find spicy vegetarian food with spice level 4 or above under 300 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: "Found spicy food." }
    ]
  });
  assert.equal(result.res.status, 200);
  const search = result.callLog.find((entry) => entry.name === "search_restaurants");
  assert.ok(search);
  assert.equal(search!.args.minSpice, 4);
});

test("orchestration: SSE final reply matches persisted conversation", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "sse-consistency@example.test");
  const convStore = createMemoryConversationStore();
  const result = await runChat({
    store, convStore, auth, message: "Find vegetarian food under 300 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: '{"reply": ' }
    ]
  });
  assert.equal(result.res.status, 200);
  const record = await convStore.get(auth.userId, result.body.conversationId);
  assert.ok(record);
  const last = record!.messages.at(-1);
  assert.ok(last);
  assert.equal(last!.content, result.body.reply);
});

test("orchestration: no sensitive identifiers are disclosed in fallback reply", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "no-leak@example.test");
  const result = await runChat({
    store, auth, message: "Find vegetarian food under 300 rupees.",
    responses: [
      { toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] },
      { content: '{"reply": ' }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.doesNotMatch(result.body.reply, /ord_|apr_|pat_|eval_|web_|sk-or-/);
});

test("orchestration: six tool steps and explicit LLM request budgets are enforced", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "limits@example.test");
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const stepResult = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "Find many options.",
    responses: [
      { toolCalls: [
        { id: "c1", name: "search_restaurants", arguments: {} },
        { id: "c2", name: "search_restaurants", arguments: {} },
        { id: "c3", name: "search_restaurants", arguments: {} }
      ] },
      { toolCalls: [
        { id: "c4", name: "search_restaurants", arguments: {} },
        { id: "c5", name: "search_restaurants", arguments: {} },
        { id: "c6", name: "search_restaurants", arguments: {} }
      ] },
      { toolCalls: [{ id: "c7", name: "search_restaurants", arguments: {} }] },
      { content: "Stopped at the step limit." }
    ]
  });
  assert.equal(stepResult.res.status, 200);
  assert.equal(stepResult.callLog.filter((entry) => entry.name === "search_restaurants").length, MAX_TOOL_STEPS);
  assert.ok(stepResult.body.toolResults.some((entry: { summary: string }) => entry.summary.includes("TOOL_STEP_LIMIT")));

  const requestLimit = await runChat({
    store, auth, message: "Loop forever.",
    responses: [{ toolCalls: [{ id: "c1", name: "search_restaurants", arguments: {} }] }]
  });
  assert.equal(requestLimit.res.status, 429);
  assert.equal(requestLimit.body.error.code, "CHAT_STEP_LIMIT");
  assert.equal(requestLimit.capture.length, MAX_LLM_CALLS);
});

test("orchestration: natural-language purchase request authorizes cart mutation", () => {
  assert.equal(hasExplicitCartMutationRequest("Order 10 paneer biryanis for the office."), true);
  assert.equal(hasExplicitCartMutationRequest("Order 10 paneer biryanis"), true);
  assert.equal(hasExplicitCartMutationRequest("Buy two masala dosas"), true);
  assert.equal(hasExplicitCartMutationRequest("Purchase 3 veg pastas for lunch"), true);
  assert.equal(hasExplicitCartMutationRequest("Please order 5 paneer biryanis"), true);
  assert.equal(hasExplicitCartMutationRequest("Can you order 2 dosas for me?"), true);
});

test("orchestration: negated, hypothetical, quoted and informational order requests do not authorize", () => {
  assert.equal(hasExplicitCartMutationRequest("Don't order 10 paneer biryanis"), false);
  assert.equal(hasExplicitCartMutationRequest("Do not order 10 paneer biryanis"), false);
  assert.equal(hasExplicitCartMutationRequest("If I order 10 paneer biryanis, what happens?"), false);
  assert.equal(hasExplicitCartMutationRequest("He said \"order 10 paneer biryanis\""), false);
  assert.equal(hasExplicitCartMutationRequest("How do I order 10 paneer biryanis?"), false);
  assert.equal(hasExplicitCartMutationRequest("Order status"), false);
  assert.equal(hasExplicitCartMutationRequest("I am not ordering 10 paneer biryanis"), false);
  assert.equal(hasExplicitCartMutationRequest("Should I order 10 paneer biryanis?"), false);
  assert.deepEqual(parseQuantityEdit("make it two"), { kind: "value", quantity: 2 });
  assert.deepEqual(parseQuantityEdit("set the quantity to 3"), { kind: "value", quantity: 3 });
  assert.equal(hasExplicitCartMutationRequest("make it two"), true);
  assert.equal(hasExplicitCartMutationRequest("Can you make it two?"), true);
  assert.equal(hasExplicitCartMutationRequest("Don't make it two"), false);
  assert.equal(hasExplicitCartMutationRequest("Should I make it two?"), false);
  assert.equal(hasExplicitCartMutationRequest("What if I make it two?"), false);
  assert.deepEqual(parseQuantityEdit("make it for two people"), { kind: "none" });
});

test("orchestration: context-free quantity edit asks which dish and mutates nothing", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "quantity-empty@example.test");
  const result = await runChat({
    store, auth, message: "make it two",
    responses: [{ content: "This model response must not be used." }]
  });
  assert.equal(result.res.status, 200);
  assert.match(result.body.reply, /which dish.*make 2/i);
  assert.ok(result.body.clarification);
  assert.ok(result.body.events.some((event: { type: string }) => event.type === "clarification_required"));
  assert.equal(result.capture.length, 0);
  assert.equal(result.body.llmRequestCount, 0);
  assert.deepEqual(result.callLog.map((entry) => entry.name), ["view_cart"]);
  assert.equal(result.body.preview, null);
  assert.equal(result.body.order, null);
  assert.equal(result.body.cart.empty, true);
  const cart = await cartOf(store, auth.userId);
  assert.equal(cart.itemCount, 0);
  assert.equal(cart.version, 0);
  assert.equal(ordersForStore(store).length, 0);
});

test("orchestration: ambiguous quantity edit with multiple dishes asks which dish", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "quantity-ambiguous@example.test");
  const cart = cartForStore(store);
  const limits = { maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: [] };
  await cart(auth.userId, { type: "add", dishId: "D0001", quantity: 1, limits });
  await cart(auth.userId, { type: "add", dishId: "D0005", quantity: 1, limits });
  const before = await cartOf(store, auth.userId);
  assert.equal(before.items.length, 2);
  const result = await runChat({
    store, auth, message: "make it two",
    responses: [{ content: "This model response must not be used." }]
  });
  assert.equal(result.res.status, 200);
  assert.match(result.body.reply, /multiple dishes/i);
  assert.match(result.body.reply, /which dish/i);
  assert.ok(result.body.clarification);
  assert.equal(result.capture.length, 0);
  assert.deepEqual(result.callLog.map((entry) => entry.name), ["view_cart"]);
  assert.equal(result.body.preview, null);
  assert.equal(result.body.order, null);
  const after = await cartOf(store, auth.userId);
  assert.deepEqual(after.items.map((item) => [item.dishId, item.quantity]), [["D0001", 1], ["D0005", 1]]);
  assert.equal(after.version, before.version);
  assert.equal(ordersForStore(store).length, 0);

  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001, D0005] });
  const searchAmbiguous = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "set it to two",
    responses: [{ content: "This model response must not be used." }]
  });
  assert.match(searchAmbiguous.body.reply, /which dish/i);
  assert.match(searchAmbiguous.body.reply, /Masala Dosa|Jain Idli/);
  assert.equal(searchAmbiguous.capture.length, 0);
  assert.equal((await cartOf(store, auth.userId)).version, before.version);
});

test("orchestration: contextual quantity edit with one cart item applies the absolute target", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "quantity-cart@example.test", { budget: 1000 });
  const limits = { maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: [] };
  await cartForStore(store)(auth.userId, { type: "add", dishId: "D0001", quantity: 1, limits });
  assert.equal((await cartOf(store, auth.userId)).items[0].quantity, 1);

  const result = await runChat({
    store, auth, message: "make it two",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001", quantity: 2 } }] },
      { content: "Updated to two servings." }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.body.clarification, null);
  assert.equal(result.capture.length, 2);
  const add = result.callLog.find((entry) => entry.name === "add_to_cart");
  assert.ok(add);
  assert.equal(add!.args.dishId, "D0001");
  assert.equal(add!.args.quantity, 1);
  const cart = await cartOf(store, auth.userId);
  assert.equal(cart.items.length, 1);
  assert.equal(cart.items[0].dishId, "D0001");
  assert.equal(cart.items[0].quantity, 2);
  assert.equal(cart.totalPaise, 54_400);
  assert.equal(result.body.preview, null);
  assert.equal(result.body.order, null);
  assert.equal(ordersForStore(store).length, 0);
});

test("orchestration: contextual quantity edit follows a single prior dish context", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "quantity-context@example.test", { budget: 1000 });
  const convStore = createMemoryConversationStore();
  const seed = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const result = await runChat({
    store, convStore, auth, conversationId: seed.id, message: "make it two",
    responses: [
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { dishId: "D0001" } }] },
      { content: "Added two servings." }
    ]
  });
  assert.equal(result.res.status, 200);
  assert.equal(result.body.clarification, null);
  assert.equal(result.capture.length, 2);
  const add = result.callLog.find((entry) => entry.name === "add_to_cart");
  assert.ok(add);
  assert.equal(add!.args.dishId, "D0001");
  assert.equal(add!.args.quantity, 2);
  const cart = await cartOf(store, auth.userId);
  assert.equal(cart.items.length, 1);
  assert.equal(cart.items[0].quantity, 2);
  assert.equal(result.body.preview, null);
  assert.equal(result.body.order, null);
  assert.equal(ordersForStore(store).length, 0);
});
