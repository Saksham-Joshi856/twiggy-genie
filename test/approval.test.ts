import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleAccount } from "../src/auth/handlers.ts";
import { digest } from "../src/auth/credentials.ts";
import { handleChat, type ChatDeps } from "../src/chat/handler.ts";
import { createMemoryConversationStore, type ConversationRecord } from "../src/chat/conversations.ts";
import type { ApprovalResult, ApprovalStage } from "../src/commerce/approvals.ts";
import type { MenuItem, Restaurant } from "../src/commerce/catalogue.ts";
import { createMemoryApprovalStore } from "../src/approvals/store.ts";
import { handleApproval, handleCancellationRequest, type ApprovalHandlerDeps } from "../src/approvals/handler.ts";
import {
  APPROVAL_PERMITTED_TOOLS,
  BLOCKED_CHAT_TOOLS,
  McpClientError,
  PERMITTED_CHAT_TOOLS,
  type McpClient
} from "../src/mcp/client.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import {
  cartForStore,
  createMemoryStore,
  ordersForStore,
  servicesFor,
  toolCatalogue
} from "./mcp-fixture.ts";

const ORIGIN = "https://example.test";
const ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: "sk-or-v1-TEST-KEY-00000000000000000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: "http://127.0.0.1:3000/mcp"
};

type Auth = { cookie: string; viewKey: string; userId: string };
type Catalogue = {
  restaurants: Map<string, Omit<Restaurant, "hours" | "priceBand">>;
  dishes: Map<string, Omit<MenuItem, "rating">>;
};
type CallLogEntry = { name: string; args: Record<string, unknown> };
type Hooks = {
  onToken?: (token: string) => void;
  onClose?: () => void;
  beforeCall?: (name: string, args: Record<string, unknown>) => void | Promise<void>;
  afterCall?: (name: string, args: Record<string, unknown>) => void | Promise<void>;
  failConnect?: boolean;
};

type PreviewShape = {
  readyForApproval: boolean;
  problem: { code: string; reason: string } | null;
  cartVersion: number;
  restaurant: { restaurantId: string; name: string };
  items: { dishId: string; name: string; quantity: number; unitRupees: string; lineRupees: string }[];
  totalRupees: string;
  etaMinutes: number;
  confirmationsNeeded: 1 | 2;
  expiresAt: string;
  approvalReference: string | null;
  approvalStage: ApprovalStage | null;
};
type ChatBody = {
  reply: string;
  events: { type: string; preview?: PreviewShape; code?: string; tool?: string }[];
  preview: PreviewShape | null;
  toolResults: { tool: string; summary: string }[];
  cart: { empty: boolean; version: number } | null;
};

function freshCatalogue(prices: Record<string, number> = {}): Catalogue {
  const restaurants: Catalogue["restaurants"] = new Map(
    [...toolCatalogue.restaurants.entries()].map(([id, shop]) => [id, { ...shop }])
  );
  const dishes: Catalogue["dishes"] = new Map(
    [...toolCatalogue.dishes.entries()].map(([id, dish]) => [id, {
      ...dish,
      allergens: dish.allergens === null ? null : [...dish.allergens]
    }])
  );
  for (const [id, pricePaise] of Object.entries(prices)) {
    const dish = dishes.get(id);
    assert.ok(dish);
    dish.pricePaise = pricePaise;
  }
  return { restaurants, dishes };
}

function jsonPost(path: string, body: object, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + path, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

async function signup(
  store: ReturnType<typeof createMemoryStore>["store"],
  email: string,
  options: { budget?: number } = {}
): Promise<Auth> {
  const res = await handleAccount(jsonPost("/api/auth/signup", {
    name: "Approval User",
    email,
    password: "offline test passphrase",
    city: "Bengaluru",
    deliveryAddress: "Bengaluru Gate 1",
    diet: "veg",
    allergens: ["peanut"],
    budget: options.budget ?? 5000,
    maxDeliveryMinutes: 60
  }), "signup", store);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const { user } = await res.json() as { user: { viewKey: string } };
  return { cookie, viewKey: user.viewKey, userId: email };
}

type MockResponse = {
  toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
  content?: string | null;
};

function llmSequence(responses: MockResponse[], capture: unknown[]): typeof fetch {
  let index = 0;
  return async (_input, init) => {
    capture.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    const message = next.toolCalls && next.toolCalls.length > 0
      ? {
          role: "assistant",
          content: next.content ?? null,
          tool_calls: next.toolCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: JSON.stringify(call.arguments) }
          }))
        }
      : { role: "assistant", content: next.content === undefined ? "done" : next.content };
    return Response.json({
      id: "chat-approval",
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ index: 0, message, finish_reason: next.toolCalls ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    });
  };
}

function makeFactory(
  store: ReturnType<typeof createMemoryStore>["store"],
  callLog: CallLogEntry[],
  hooks: Hooks = {}
): NonNullable<ChatDeps["createMcpClient"]> {
  const services = servicesFor(store);
  return (options) => {
    hooks.onToken?.(options.token);
    const client = new Client({ name: "chat-approval-test", version: "1.0.0" });
    const url = options.url instanceof URL ? options.url : new URL(options.url);
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: "Bearer " + options.token } },
      fetch: async (input, init) => {
        const request = new Request(input, init);
        return handleMcpRequest(request, store, services);
      }
    });
    let closed = false;
    const mcp: McpClient = {
      connect: async (signal) => {
        if (hooks.failConnect) throw new McpClientError("MCP_CONNECTION_FAILED", "Could not connect to the MCP server.");
        await client.connect(transport, signal ? { signal } : undefined);
      },
      listTools: async () => (await client.listTools()).tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? "",
        inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>
      })),
      callTool: async (name, args, signal) => {
        callLog.push({ name, args: { ...args } });
        await hooks.beforeCall?.(name, args);
        const result = await client.callTool({ name, arguments: args }, undefined, signal ? { signal } : undefined);
        await hooks.afterCall?.(name, args);
        return result as never;
      },
      close: async () => {
        if (closed) return;
        closed = true;
        hooks.onClose?.();
        try { await transport.close(); } catch { /* cleanup */ }
        try { await client.close(); } catch { /* cleanup */ }
      }
    };
    return mcp;
  };
}

type Prepared = {
  catalogue: Catalogue;
  store: ReturnType<typeof createMemoryStore>["store"];
  users: ReturnType<typeof createMemoryStore>["users"];
  clock: ReturnType<typeof createMemoryStore>["clock"];
  approvals: ReturnType<typeof createMemoryApprovalStore>;
  conversations: ReturnType<typeof createMemoryConversationStore>;
  auth: Auth;
  conversation: ConversationRecord;
  reference: string;
  preview: PreviewShape;
  capture: unknown[];
  chatCallLog: CallLogEntry[];
  chatBody: ChatBody;
};

async function setupOrder(options: {
  quantity?: number;
  prices?: Record<string, number>;
  email?: string;
  catalogue?: Catalogue;
} = {}): Promise<Prepared> {
  const catalogue = options.catalogue ?? freshCatalogue(options.prices ?? {});
  const memory = createMemoryStore(catalogue);
  const approvals = createMemoryApprovalStore();
  const conversations = createMemoryConversationStore();
  const auth = await signup(memory.store, options.email ?? `buyer-${randomUUID().slice(0, 8)}@example.test`);
  const added = await cartForStore(memory.store)(auth.userId, {
    type: "add",
    dishId: "D0001",
    quantity: options.quantity ?? 1,
    limits: { maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: [] }
  });
  assert.equal(added.error, undefined, "cart setup must succeed");
  const seed = await conversations.create(auth.userId, {
    intent: {},
    lastSearch: [{
      restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0001",
      dishName: "Masala Dosa", priceRupees: "272.00", etaMinutes: 10
    }]
  });
  const capture: unknown[] = [];
  const chatCallLog: CallLogEntry[] = [];
  const res = await handleChat(jsonPost("/api/chat", {
    message: "Preview my order.",
    conversationId: seed.id
  }, { cookie: auth.cookie, "x-twiggy-view": auth.viewKey }), {
    store: memory.store,
    conversationStore: conversations,
    approvalStore: approvals,
    env: ENV,
    fetchImpl: llmSequence([
      { toolCalls: [{ id: "p1", name: "preview_order", arguments: {} }] },
      { content: "The preview is ready for your approval." }
    ], capture),
    createMcpClient: makeFactory(memory.store, chatCallLog),
    now: () => memory.clock.now.getTime()
  });
  assert.equal(res.status, 200);
  const body = await res.json() as ChatBody;
  const previewReady = body.events.find((event) => event.type === "preview_ready");
  const preview = previewReady?.preview;
  assert.ok(preview, "preview_ready must be emitted");
  const reference = preview.approvalReference;
  assert.ok(reference && reference.startsWith("apr_"), "preview must carry an opaque approval reference");
  const conversation = await conversations.get(auth.userId, seed.id);
  assert.ok(conversation);
  return {
    catalogue,
    store: memory.store,
    users: memory.users,
    clock: memory.clock,
    approvals,
    conversations,
    auth,
    conversation,
    reference,
    preview,
    capture,
    chatCallLog,
    chatBody: body
  };
}

function handlerDeps(prepared: Prepared, callLog: CallLogEntry[], hooks: Hooks = {}): ApprovalHandlerDeps {
  return {
    accounts: prepared.store,
    conversations: prepared.conversations,
    approvals: prepared.approvals,
    env: ENV,
    createMcpClient: makeFactory(prepared.store, callLog, hooks),
    now: () => prepared.clock.now.getTime()
  };
}

type ApproveOptions = {
  auth?: Auth;
  callLog?: CallLogEntry[];
  hooks?: Hooks;
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;
  request?: (request: Request) => Request;
};

async function approve(prepared: Prepared, reference: string, options: ApproveOptions = {}) {
  const auth = options.auth ?? prepared.auth;
  const callLog = options.callLog ?? [];
  const request = new Request(ORIGIN + "/api/chat/approve", {
    method: "POST",
    headers: {
      origin: ORIGIN,
      "content-type": "application/json",
      cookie: auth.cookie,
      "x-twiggy-view": auth.viewKey,
      ...options.headers
    },
    body: JSON.stringify({ approvalReference: reference, ...(options.extra ?? {}) })
  });
  const res = await handleApproval(options.request ? options.request(request) : request, handlerDeps(prepared, callLog, options.hooks));
  const body = await res.json() as ApprovalResult;
  return { res, body, callLog };
}

async function requestCancellation(
  prepared: Prepared,
  orderId: string,
  options: { auth?: Auth; conversationId?: string; callLog?: CallLogEntry[]; hooks?: Hooks; extra?: Record<string, unknown> } = {}
) {
  const auth = options.auth ?? prepared.auth;
  const callLog = options.callLog ?? [];
  const res = await handleCancellationRequest(jsonPost("/api/chat/cancel", {
    conversationId: options.conversationId ?? prepared.conversation.id,
    orderId,
    ...(options.extra ?? {})
  }, { cookie: auth.cookie, "x-twiggy-view": auth.viewKey }), handlerDeps(prepared, callLog, options.hooks));
  const body = await res.json() as ApprovalResult;
  return { res, body, callLog };
}

async function activeConversation(prepared: Prepared, conversationId = prepared.conversation.id) {
  const conversation = await prepared.conversations.get(prepared.auth.userId, conversationId);
  assert.ok(conversation);
  return conversation;
}

function assertNoSecrets(value: unknown, secrets: string[]) {
  const text = JSON.stringify(value);
  for (const secret of secrets) {
    assert.ok(secret.length > 0);
    assert.equal(text.includes(secret), false, "response must not include a secret value");
  }
  assert.doesNotMatch(text, /pat_[\w-]{43}|sk-or-|Bearer\s+\S+/);
}

test("approval: preview event exposes safe approval metadata and never gives the reference to the model", async () => {
  const prepared = await setupOrder();
  assert.equal(prepared.preview.readyForApproval, true);
  assert.equal(prepared.preview.problem, null);
  assert.equal(prepared.preview.approvalStage, "awaiting_approval");
  assert.equal(prepared.preview.confirmationsNeeded, 1);
  assert.equal(prepared.preview.totalRupees, "272.00");
  assert.equal(prepared.preview.restaurant.restaurantId, "R001");
  assert.equal(prepared.preview.items[0].dishId, "D0001");
  assert.equal(prepared.preview.items[0].quantity, 1);
  assert.ok(prepared.preview.expiresAt);
  const serialized = JSON.stringify(prepared.chatBody);
  assert.doesNotMatch(serialized, /ord_|confirmationId|secondApprovalId|idempotencyKey|Bengaluru Gate 1|deliveryAddress/i);
  const modelContext = JSON.stringify(prepared.capture);
  assert.doesNotMatch(modelContext, /apr_[A-Za-z0-9_-]{43}|ord_[A-Za-z0-9_-]{43}|Bengaluru Gate 1/);
  assert.equal(modelContext.includes(prepared.reference), false, "model must not receive the opaque approval reference");
  assert.equal(ordersForStore(prepared.store).length, 0);
});

test("approval: invalid, unauthenticated, foreign-origin, tampered and foreign-account references are rejected", async () => {
  const prepared = await setupOrder();
  const callLog: CallLogEntry[] = [];
  const deps = handlerDeps(prepared, callLog);

  const anonymous = await handleApproval(jsonPost("/api/chat/approve", { approvalReference: prepared.reference }), deps);
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json() as ApprovalResult).error?.code, "INVALID_SESSION");

  const bearer = await handleApproval(jsonPost("/api/chat/approve", { approvalReference: prepared.reference }, {
    authorization: "Bearer pat_" + "a".repeat(43),
    cookie: "",
    "x-twiggy-view": ""
  }), deps);
  assert.equal(bearer.status, 401);
  assert.equal((await bearer.json() as ApprovalResult).error?.code, "INVALID_SESSION");

  const wrongOrigin = await approve(prepared, prepared.reference, { headers: { origin: "https://evil.test" } });
  assert.equal(wrongOrigin.res.status, 403);
  assert.equal(wrongOrigin.body.error?.code, "INVALID_ORIGIN");

  const extra = await approve(prepared, prepared.reference, { extra: { secondApprovalId: randomUUID() } });
  assert.equal(extra.res.status, 400);
  assert.equal(extra.body.error?.code, "INVALID_INPUT");

  const badStage = await approve(prepared, prepared.reference, { extra: { confirmSecond: "yes" } });
  assert.equal(badStage.res.status, 400);
  assert.equal(badStage.body.error?.code, "INVALID_INPUT");

  const prematureSingle = await approve(prepared, prepared.reference, { extra: { confirmSecond: true } });
  assert.equal(prematureSingle.res.status, 409);
  assert.equal(prematureSingle.body.state, "awaiting_approval");
  assert.equal(prematureSingle.body.error?.code, "INVALID_APPROVAL_STAGE");
  assert.equal(prematureSingle.body.order, null);

  const invalid = await approve(prepared, "not-an-approval-reference");
  assert.equal(invalid.res.status, 400);
  assert.equal(invalid.body.error?.code, "INVALID_INPUT");

  const unknown = await approve(prepared, "apr_" + "b".repeat(43));
  assert.equal(unknown.res.status, 404);
  assert.equal(unknown.body.error?.code, "APPROVAL_NOT_FOUND");

  const other = await signup(prepared.store, `other-${randomUUID().slice(0, 8)}@example.test`);
  const foreign = await approve(prepared, prepared.reference, { auth: other });
  assert.equal(foreign.res.status, 404);
  assert.equal(foreign.body.error?.code, "APPROVAL_NOT_FOUND");
  assert.deepEqual(foreign.body, unknown.body, "foreign and missing references share the same safe response");

  for (const response of [anonymous, bearer, wrongOrigin.res, extra.res, badStage.res, prematureSingle.res, invalid.res, unknown.res, foreign.res]) {
    assert.match(response.headers.get("cache-control") ?? "", /private, no-store/);
  }
  assert.equal(callLog.length, 0, "rejected requests must not call MCP");
  assert.equal(ordersForStore(prepared.store).length, 0);
  assertNoSecrets([wrongOrigin.body, extra.body, badStage.body, invalid.body, unknown.body, foreign.body], [prepared.reference]);
  assert.equal(JSON.stringify(prematureSingle.body).includes("ord_"), false);
  assert.equal(JSON.stringify(prematureSingle.body).includes("idempotencyKey"), false);
});

test("approval: one approval below INR 2000 places once, clears the cart, replays safely and cleans credentials", async () => {
  const prepared = await setupOrder();
  const callLog: CallLogEntry[] = [];
  const tokens: string[] = [];
  let closes = 0;
  const hooks: Hooks = {
    onToken: (token) => tokens.push(token),
    onClose: () => { closes += 1; }
  };
  const first = await approve(prepared, prepared.reference, { callLog, hooks });
  assert.equal(first.res.status, 200);
  assert.equal(first.body.state, "placed");
  assert.equal(first.body.error, null);
  assert.equal(first.body.replayed, false);
  assert.equal(first.body.approval?.currentStage, "placed");
  assert.equal(first.body.approval?.requiredApprovals, 1);
  assert.equal(first.body.order?.totalRupees, "272.00");
  assert.equal(first.body.order?.status, "PLACED");
  assert.equal(first.body.order?.replayed, false);
  assert.ok(first.body.order?.orderId);
  assert.equal(ordersForStore(prepared.store).length, 1);
  const cart = await cartForStore(prepared.store)(prepared.auth.userId, { type: "read" });
  assert.equal(cart.cart.itemCount, 0, "checkout must clear the shared cart");
  assert.deepEqual(callLog.map((entry) => entry.name), ["place_order"]);
  assert.equal(callLog[0].args.approved, true);
  assert.match(String(callLog[0].args.confirmationId), /^ord_/);
  assert.match(String(callLog[0].args.idempotencyKey), /^chat-/);
  assert.equal("secondApprovalId" in callLog[0].args, false);
  assert.equal(tokens.length, 1);
  assert.equal(closes, 1);
  assert.equal(await prepared.store.resolve(digest(tokens[0]), "PERSONAL"), null, "delegated credential must be revoked");
  assertNoSecrets(first.body, [
    String(callLog[0].args.confirmationId),
    String(callLog[0].args.idempotencyKey),
    tokens[0]
  ]);

  const repeatLog: CallLogEntry[] = [];
  let repeatTokens = 0;
  const repeat = await approve(prepared, prepared.reference, {
    callLog: repeatLog,
    hooks: { onToken: () => { repeatTokens += 1; } }
  });
  assert.equal(repeat.res.status, 200);
  assert.equal(repeat.body.state, "placed");
  assert.equal(repeat.body.replayed, true);
  assert.equal(repeat.body.order?.orderId, first.body.order?.orderId);
  assert.equal(repeat.body.order?.replayed, true);
  assert.equal(ordersForStore(prepared.store).length, 1, "repeat approval must not create a duplicate order");
  assert.equal(repeatLog.length, 0, "repeat approval returns the stored authoritative receipt");
  assert.equal(repeatTokens, 0);
});

test("approval: exactly INR 2000 needs one approval while INR 2000.01 needs two separate approvals", async () => {
  const boundary = await setupOrder({ prices: { D0001: 200000 } });
  assert.equal(boundary.preview.totalRupees, "2000.00");
  assert.equal(boundary.preview.confirmationsNeeded, 1);
  const singleLog: CallLogEntry[] = [];
  const single = await approve(boundary, boundary.reference, { callLog: singleLog });
  assert.equal(single.res.status, 200);
  assert.equal(single.body.state, "placed");
  assert.equal(ordersForStore(boundary.store).length, 1);
  assert.equal(singleLog.length, 1);
  assert.equal("secondApprovalId" in singleLog[0].args, false);

  const high = await setupOrder({ prices: { D0001: 200001 } });
  assert.equal(high.preview.totalRupees, "2000.01");
  assert.equal(high.preview.confirmationsNeeded, 2);
  assert.equal(high.preview.approvalStage, "awaiting_approval");
  const firstLog: CallLogEntry[] = [];
  const first = await approve(high, high.reference, { callLog: firstLog });
  assert.equal(first.res.status, 202);
  assert.equal(first.body.state, "awaiting_second_approval");
  assert.equal(first.body.approval?.currentStage, "awaiting_second_approval");
  assert.equal(first.body.approval?.requiredApprovals, 2);
  assert.equal(first.body.order, null);
  assert.equal(first.body.replayed, false);
  assert.equal(ordersForStore(high.store).length, 0, "first approval must not create an order");
  assert.equal(firstLog.length, 1);
  assert.equal("secondApprovalId" in firstLog[0].args, false);
  assertNoSecrets(first.body, [String(firstLog[0].args.confirmationId), String(firstLog[0].args.idempotencyKey)]);

  const secondLog: CallLogEntry[] = [];
  const second = await approve(high, high.reference, { callLog: secondLog, extra: { confirmSecond: true } });
  assert.equal(second.res.status, 200);
  assert.equal(second.body.state, "placed");
  assert.equal(second.body.order?.totalRupees, "2000.01");
  assert.equal(second.body.replayed, false);
  assert.equal(ordersForStore(high.store).length, 1);
  assert.equal(secondLog.length, 1);
  assert.equal(secondLog[0].args.confirmationId, firstLog[0].args.confirmationId);
  assert.equal(secondLog[0].args.idempotencyKey, firstLog[0].args.idempotencyKey);
  assert.match(String(secondLog[0].args.secondApprovalId), /^[0-9a-f-]{36}$/i);
  assertNoSecrets(second.body, [
    String(secondLog[0].args.confirmationId),
    String(secondLog[0].args.idempotencyKey),
    String(secondLog[0].args.secondApprovalId)
  ]);

  const repeat = await approve(high, high.reference);
  assert.equal(repeat.res.status, 200);
  assert.equal(repeat.body.state, "placed");
  assert.equal(repeat.body.replayed, true);
  assert.equal(repeat.body.order?.orderId, second.body.order?.orderId);
  assert.equal(ordersForStore(high.store).length, 1);
});

test("approval: high-value first approval is repeatable without placing an order and a premature second action is rejected", async () => {
  const high = await setupOrder({ prices: { D0001: 200001 } });
  const premature = await approve(high, high.reference, { extra: { stage: "second" } });
  assert.equal(premature.res.status, 400);
  assert.equal(premature.body.error?.code, "INVALID_INPUT");
  const earlySecondLog: CallLogEntry[] = [];
  const earlySecond = await approve(high, high.reference, { callLog: earlySecondLog, extra: { confirmSecond: true } });
  assert.equal(earlySecond.res.status, 409);
  assert.equal(earlySecond.body.state, "awaiting_approval");
  assert.equal(earlySecond.body.error?.code, "SECOND_APPROVAL_NOT_READY");
  assert.equal(earlySecond.body.order, null);
  assert.equal(earlySecondLog.length, 0, "premature second confirmation must not call MCP");
  assert.equal(ordersForStore(high.store).length, 0);

  const logs: CallLogEntry[][] = [[], []];
  const first = await Promise.all([
    approve(high, high.reference, { callLog: logs[0] }),
    approve(high, high.reference, { callLog: logs[1] })
  ]);
  for (const response of first) {
    assert.equal(response.res.status, 202);
    assert.equal(response.body.state, "awaiting_second_approval");
    assert.equal(response.body.order, null);
  }
  assert.equal(ordersForStore(high.store).length, 0);
  const keys = [...logs[0], ...logs[1]].map((entry) => [entry.name, entry.args.confirmationId, entry.args.idempotencyKey]);
  assert.equal(keys.length, 2);
  assert.deepEqual(keys[0], keys[1], "repeated first approval must reuse the same preview and idempotency key");
  assert.equal("secondApprovalId" in logs[0][0].args, false);
  assert.equal("secondApprovalId" in logs[1][0].args, false);

  const repeatLog: CallLogEntry[] = [];
  const repeatedFirst = await approve(high, high.reference, { callLog: repeatLog });
  assert.equal(repeatedFirst.res.status, 202);
  assert.equal(repeatedFirst.body.state, "awaiting_second_approval");
  assert.equal(repeatedFirst.body.replayed, true);
  assert.equal(repeatedFirst.body.order, null);
  assert.equal(repeatLog.length, 0, "a repeated first action must not act as the second approval");
  assert.equal(ordersForStore(high.store).length, 0);

  const final = await approve(high, high.reference, { extra: { confirmSecond: true } });
  assert.equal(final.res.status, 200);
  assert.equal(final.body.state, "placed");
  assert.equal(ordersForStore(high.store).length, 1);
});

test("approval: concurrent single and concurrent final approvals create exactly one order", async () => {
  const single = await setupOrder();
  const sharedLog: CallLogEntry[] = [];
  const [one, two] = await Promise.all([
    approve(single, single.reference, { callLog: sharedLog }),
    approve(single, single.reference, { callLog: sharedLog })
  ]);
  for (const response of [one, two]) {
    assert.equal(response.res.status, 200);
    assert.equal(response.body.state, "placed");
    assert.equal(response.body.order?.orderId, one.body.order?.orderId);
  }
  assert.equal(ordersForStore(single.store).length, 1);

  const high = await setupOrder({ prices: { D0001: 200001 } });
  const first = await approve(high, high.reference);
  assert.equal(first.res.status, 202);
  const finalLog: CallLogEntry[] = [];
  const [a, b] = await Promise.all([
    approve(high, high.reference, { callLog: finalLog, extra: { confirmSecond: true } }),
    approve(high, high.reference, { callLog: finalLog, extra: { confirmSecond: true } })
  ]);
  for (const response of [a, b]) {
    assert.equal(response.res.status, 200);
    assert.equal(response.body.state, "placed");
    assert.equal(response.body.order?.orderId, a.body.order?.orderId);
  }
  assert.equal(ordersForStore(high.store).length, 1);
  assert.equal(finalLog.filter((entry) => entry.name === "place_order").length, 2);
});

test("approval: a lost response reconciles with the same key and never creates a duplicate order", async () => {
  const prepared = await setupOrder();
  const firstLog: CallLogEntry[] = [];
  const tokens: string[] = [];
  let closes = 0;
  let failOnce = true;
  const first = await approve(prepared, prepared.reference, {
    callLog: firstLog,
    hooks: {
      onToken: (token) => tokens.push(token),
      onClose: () => { closes += 1; },
      afterCall: (name) => {
        if (name === "place_order" && failOnce) {
          failOnce = false;
          throw new McpClientError("MCP_CALL_FAILED", "Tool execution failed.");
        }
      }
    }
  });
  assert.equal(first.res.status, 503);
  assert.equal(first.body.state, "failed");
  assert.equal(first.body.error?.code, "APPROVAL_UNCERTAIN");
  assert.equal(tokens.length, 1);
  assert.equal(closes, 1);
  assert.equal(await prepared.store.resolve(digest(tokens[0]), "PERSONAL"), null);
  assert.equal(ordersForStore(prepared.store).length, 1, "the simulated failure happened after the real MCP placement");

  const retryLog: CallLogEntry[] = [];
  const retry = await approve(prepared, prepared.reference, { callLog: retryLog });
  assert.equal(retry.res.status, 200);
  assert.equal(retry.body.state, "placed");
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.body.order?.orderId, ordersForStore(prepared.store)[0].id);
  assert.equal(ordersForStore(prepared.store).length, 1, "retry must replay, not duplicate");
  assert.equal(retryLog.length, 1);
  assert.equal(retryLog[0].args.confirmationId, firstLog[0].args.confirmationId);
  assert.equal(retryLog[0].args.idempotencyKey, firstLog[0].args.idempotencyKey);
  assertNoSecrets([first.body, retry.body], [
    String(firstLog[0].args.confirmationId),
    String(firstLog[0].args.idempotencyKey),
    tokens[0]
  ]);
});

test("approval: an expired preview is rejected before any MCP call and creates no order", async () => {
  const prepared = await setupOrder();
  prepared.clock.now = new Date(Date.parse(prepared.preview.expiresAt) + 1);
  const callLog: CallLogEntry[] = [];
  const tokens: string[] = [];
  const expired = await approve(prepared, prepared.reference, {
    callLog,
    hooks: { onToken: (token) => tokens.push(token) }
  });
  assert.equal(expired.res.status, 410);
  assert.equal(expired.body.state, "expired");
  assert.equal(expired.body.error?.code, "PREVIEW_EXPIRED");
  assert.equal(expired.body.approval?.currentStage, "expired");
  assert.equal(callLog.length, 0);
  assert.equal(tokens.length, 0);
  assert.equal(ordersForStore(prepared.store).length, 0);

  const repeat = await approve(prepared, prepared.reference);
  assert.equal(repeat.res.status, 410);
  assert.equal(repeat.body.state, "expired");
});

test("approval: changed cart, conversation constraints and saved profile reject stale previews", async () => {
  const staleCart = await setupOrder();
  await cartForStore(staleCart.store)(staleCart.auth.userId, {
    type: "add",
    dishId: "D0001",
    quantity: 1,
    limits: { maxPaise: null, maxMinutes: null, requestedDiet: null, excludedAllergens: [] }
  });
  const cartLog: CallLogEntry[] = [];
  const cartResult = await approve(staleCart, staleCart.reference, { callLog: cartLog });
  assert.equal(cartResult.res.status, 409);
  assert.equal(cartResult.body.state, "stale");
  assert.equal(cartResult.body.error?.code, "STALE_PREVIEW");
  assert.equal(cartLog.length, 1, "cart consistency is rechecked through MCP placement");
  assert.equal(ordersForStore(staleCart.store).length, 0);

  const changedIntent = await setupOrder();
  const conversation = await activeConversation(changedIntent);
  const updatedConversation = await changedIntent.conversations.update(
    changedIntent.auth.userId,
    conversation.id,
    conversation.version,
    { intent: { diet: "jain" } }
  );
  assert.ok(updatedConversation);
  const intentLog: CallLogEntry[] = [];
  const intentResult = await approve(changedIntent, changedIntent.reference, { callLog: intentLog });
  assert.equal(intentResult.res.status, 409);
  assert.equal(intentResult.body.state, "stale");
  assert.equal(intentResult.body.error?.code, "CONSTRAINTS_CHANGED");
  assert.equal(intentLog.length, 0);
  assert.equal(ordersForStore(changedIntent.store).length, 0);

});

test("approval: changed saved profile, allergen data, diet, price and restaurant closure are rechecked", async () => {
  const profileChange = await setupOrder();
  const user = profileChange.users.get(profileChange.auth.userId)!;
  await profileChange.store.update(profileChange.auth.userId, { ...user.profile, diet: "jain" });
  const profileResult = await approve(profileChange, profileChange.reference);
  assert.equal(profileResult.res.status, 409);
  assert.equal(profileResult.body.state, "stale");
  assert.equal(profileResult.body.error?.code, "CONSTRAINTS_CHANGED");
  assert.equal(ordersForStore(profileChange.store).length, 0);

  const allergen = await setupOrder();
  const allergenDish = allergen.catalogue.dishes.get("D0001")!;
  allergenDish.allergens = ["peanut"];
  const allergenResult = await approve(allergen, allergen.reference);
  assert.equal(allergenResult.res.status, 409);
  assert.equal(allergenResult.body.state, "stale");
  assert.equal(allergenResult.body.error?.code, "ALLERGEN");
  assert.equal(ordersForStore(allergen.store).length, 0);

  const diet = await setupOrder();
  const dietDish = diet.catalogue.dishes.get("D0001")!;
  dietDish.kind = "meat";
  const dietResult = await approve(diet, diet.reference);
  assert.equal(dietResult.res.status, 409);
  assert.equal(dietResult.body.state, "stale");
  assert.equal(dietResult.body.error?.code, "DIET");
  assert.equal(ordersForStore(diet.store).length, 0);

  const price = await setupOrder();
  const pricedDish = price.catalogue.dishes.get("D0001")!;
  pricedDish.pricePaise = 28000;
  const priceResult = await approve(price, price.reference);
  assert.equal(priceResult.res.status, 409);
  assert.equal(priceResult.body.state, "stale");
  assert.equal(priceResult.body.error?.code, "STALE_PREVIEW");
  assert.equal(ordersForStore(price.store).length, 0);

  const closed = await setupOrder();
  closed.catalogue.restaurants.get("R001")!.open = false;
  const closedResult = await approve(closed, closed.reference);
  assert.equal(closedResult.res.status, 409);
  assert.equal(closedResult.body.state, "stale");
  assert.equal(closedResult.body.error?.code, "CLOSED");
  assert.equal(ordersForStore(closed.store).length, 0);
});

test("approval: multiple previews and browser tabs stay bound to their own opaque reference", async () => {
  const prepared = await setupOrder();
  const secondConversation = await prepared.conversations.create(prepared.auth.userId, {
    intent: {},
    lastSearch: [{
      restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0001",
      dishName: "Masala Dosa", priceRupees: "272.00", etaMinutes: 10
    }]
  });
  const capture: unknown[] = [];
  const res = await handleChat(jsonPost("/api/chat", {
    message: "Preview my order.",
    conversationId: secondConversation.id
  }, { cookie: prepared.auth.cookie, "x-twiggy-view": prepared.auth.viewKey }), {
    store: prepared.store,
    conversationStore: prepared.conversations,
    approvalStore: prepared.approvals,
    env: ENV,
    fetchImpl: llmSequence([
      { toolCalls: [{ id: "p2", name: "preview_order", arguments: {} }] },
      { content: "The preview is ready for your approval." }
    ], capture),
    createMcpClient: makeFactory(prepared.store, []),
    now: () => prepared.clock.now.getTime()
  });
  assert.equal(res.status, 200);
  const body = await res.json() as ChatBody;
  const secondReference = body.events.find((event) => event.type === "preview_ready")?.preview?.approvalReference;
  assert.ok(secondReference);
  assert.notEqual(secondReference, prepared.reference);
  const firstRecord = await prepared.approvals.findByReference(prepared.auth.userId, digest(prepared.reference));
  const secondRecord = await prepared.approvals.findByReference(prepared.auth.userId, digest(secondReference!));
  assert.ok(firstRecord && secondRecord);
  assert.notEqual(firstRecord.id, secondRecord.id);
  assert.notEqual(firstRecord.previewId, secondRecord.previewId);

  const second = await approve(prepared, secondReference!);
  assert.equal(second.res.status, 200);
  assert.equal(second.body.state, "placed");
  assert.equal(ordersForStore(prepared.store).length, 1);
  const first = await approve(prepared, prepared.reference);
  assert.equal(first.res.status, 409);
  assert.equal(first.body.state, "stale");
  assert.equal(ordersForStore(prepared.store).length, 1, "the other preview must not create a second order");
});

test("chat: a yes message, model placement or model cancellation cannot approve or mutate an order", async () => {
  const prepared = await setupOrder();
  const callLog: CallLogEntry[] = [];
  const capture: unknown[] = [];
  const fakeConfirmation = "ord_" + "x".repeat(43);
  const res = await handleChat(jsonPost("/api/chat", {
    message: "Yes, place and cancel it now.",
    conversationId: prepared.conversation.id
  }, { cookie: prepared.auth.cookie, "x-twiggy-view": prepared.auth.viewKey }), {
    store: prepared.store,
    conversationStore: prepared.conversations,
    approvalStore: prepared.approvals,
    env: ENV,
    fetchImpl: llmSequence([
      {
        toolCalls: [
          { id: "c1", name: "place_order", arguments: { confirmationId: fakeConfirmation, approved: true, idempotencyKey: "chat-fake-key-0001" } },
          { id: "c2", name: "cancel_order", arguments: { orderId: randomUUID(), confirmed: true } }
        ]
      },
      { content: "Order actions are not available in chat." }
    ], capture),
    createMcpClient: makeFactory(prepared.store, callLog),
    now: () => prepared.clock.now.getTime()
  });
  assert.equal(res.status, 200);
  const body = await res.json() as ChatBody;
  const blocked = body.toolResults.filter((entry) => entry.summary.includes("TOOL_NOT_PERMITTED"));
  assert.equal(blocked.length, 2);
  assert.equal(callLog.filter((entry) => entry.name === "place_order" || entry.name === "cancel_order").length, 0);
  assert.equal(ordersForStore(prepared.store).length, 0);
  const modelRequest = capture[0] as { tools?: { function?: { name?: string } }[] };
  const toolNames = (modelRequest.tools ?? []).map((tool) => tool.function?.name);
  assert.deepEqual(toolNames.sort(), [...PERMITTED_CHAT_TOOLS].sort());
  assert.equal(toolNames.includes("place_order"), false);
  assert.equal(toolNames.includes("cancel_order"), false);
  assert.equal(JSON.stringify(capture).includes(prepared.reference), false, "model context must not include the real approval reference");
  assert.doesNotMatch(JSON.stringify(capture), /apr_[A-Za-z0-9_-]{43}/);
  assert.equal(APPROVAL_PERMITTED_TOOLS.has("place_order"), true);
  assert.equal(APPROVAL_PERMITTED_TOOLS.has("cancel_order"), true);
  assert.equal(APPROVAL_PERMITTED_TOOLS.has("track_order"), true);
  assert.equal(PERMITTED_CHAT_TOOLS.has("place_order"), false);
  assert.equal(PERMITTED_CHAT_TOOLS.has("cancel_order"), false);
  assert.equal(BLOCKED_CHAT_TOOLS.has("place_order"), true);

  const afterChat = await approve(prepared, prepared.reference);
  assert.equal(afterChat.res.status, 200, "the explicit application approval still works after the chat attempt");
  assert.equal(afterChat.body.state, "placed");
  assert.equal(ordersForStore(prepared.store).length, 1);
});

test("cancellation: request creates an approval card only; explicit approval cancels once and repeats safely", async () => {
  const prepared = await setupOrder();
  const placed = await approve(prepared, prepared.reference);
  assert.equal(placed.res.status, 200);
  const orderId = placed.body.order!.orderId;
  assert.equal(ordersForStore(prepared.store).length, 1);

  const requestLog: CallLogEntry[] = [];
  const tokens: string[] = [];
  let closes = 0;
  const request = await requestCancellation(prepared, orderId, {
    callLog: requestLog,
    hooks: { onToken: (token) => tokens.push(token), onClose: () => { closes += 1; } }
  });
  assert.equal(request.res.status, 200);
  assert.equal(request.body.state, "cancellation_requested");
  assert.equal(request.body.approval?.kind, "cancellation");
  assert.equal(request.body.approval?.currentStage, "cancellation_requested");
  assert.equal(request.body.approval?.cartVersion, null);
  assert.equal(request.body.approval?.requiredApprovals, 1);
  assert.equal(request.body.trackedOrder?.orderId, orderId);
  assert.equal(request.body.trackedOrder?.status, "PLACED");
  assert.equal(request.body.trackedOrder?.canCancel, true);
  assert.deepEqual(requestLog.map((entry) => entry.name), ["track_order"]);
  assert.equal(ordersForStore(prepared.store)[0].status, "PLACED", "requesting cancellation must not cancel");
  assert.equal(tokens.length, 1);
  assert.equal(closes, 1);
  assert.equal(await prepared.store.resolve(digest(tokens[0]), "PERSONAL"), null);
  const reference = request.body.approval!.approvalReference;
  assert.match(reference, /^apr_/);

  const secondStageLog: CallLogEntry[] = [];
  const wrongStage = await approve(prepared, reference, { callLog: secondStageLog, extra: { confirmSecond: true } });
  assert.equal(wrongStage.res.status, 409);
  assert.equal(wrongStage.body.error?.code, "INVALID_APPROVAL_STAGE");
  assert.equal(secondStageLog.length, 0, "a cancellation never accepts a second approval action");
  assert.equal(ordersForStore(prepared.store)[0].status, "PLACED");

  const approveLog: CallLogEntry[] = [];
  const cancelled = await approve(prepared, reference, { callLog: approveLog });
  assert.equal(cancelled.res.status, 200);
  assert.equal(cancelled.body.state, "cancelled");
  assert.equal(cancelled.body.approval?.currentStage, "cancelled");
  assert.equal(cancelled.body.trackedOrder?.orderId, orderId);
  assert.equal(cancelled.body.trackedOrder?.status, "CANCELLED");
  assert.equal(cancelled.body.trackedOrder?.canCancel, false);
  assert.equal(cancelled.body.trackedOrder?.estimatedDeliveryAt, null);
  assert.equal(cancelled.body.trackedOrder?.timeline.filter((event) => event.status === "CANCELLED").length, 1);
  assert.deepEqual(approveLog.map((entry) => entry.name), ["cancel_order"]);
  assert.equal(ordersForStore(prepared.store)[0].status, "CANCELLED");
  const cart = await cartForStore(prepared.store)(prepared.auth.userId, { type: "read" });
  assert.equal(cart.cart.itemCount, 0, "cancellation never restores cart items");
  assertNoSecrets(cancelled.body, [tokens[0]]);

  const repeatLog: CallLogEntry[] = [];
  const repeat = await approve(prepared, reference, { callLog: repeatLog });
  assert.equal(repeat.res.status, 200);
  assert.equal(repeat.body.state, "cancelled");
  assert.equal(repeat.body.replayed, true);
  assert.equal(repeat.body.trackedOrder?.timeline.filter((event) => event.status === "CANCELLED").length, 1);
  assert.equal(repeatLog.length, 0, "repeat approval returns the stored cancelled order");
  assert.equal(ordersForStore(prepared.store)[0].status, "CANCELLED");

  const requestAgainLog: CallLogEntry[] = [];
  const again = await requestCancellation(prepared, orderId, { callLog: requestAgainLog });
  assert.equal(again.res.status, 200);
  assert.equal(again.body.state, "cancelled");
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.trackedOrder?.status, "CANCELLED");
  assert.equal(again.body.trackedOrder?.timeline.filter((event) => event.status === "CANCELLED").length, 1);
  assert.deepEqual(requestAgainLog.map((entry) => entry.name), ["track_order"]);
});

test("cancellation: too-late cancellation returns the actual order status and leaves it uncancelled", async () => {
  const prepared = await setupOrder();
  const placed = await approve(prepared, prepared.reference);
  const orderId = placed.body.order!.orderId;
  const eta = placed.body.order!.etaMinutes;
  prepared.clock.now = new Date(Date.parse(placed.body.order!.placedAt) + eta * 60_000 * 0.4);

  const requestLog: CallLogEntry[] = [];
  const lateRequest = await requestCancellation(prepared, orderId, { callLog: requestLog });
  assert.equal(lateRequest.res.status, 409);
  assert.equal(lateRequest.body.state, "failed");
  assert.equal(lateRequest.body.error?.code, "TOO_LATE_TO_CANCEL");
  assert.equal(lateRequest.body.approval, null);
  assert.equal(lateRequest.body.trackedOrder?.status, "PREPARING");
  assert.equal(lateRequest.body.trackedOrder?.canCancel, false);
  assert.deepEqual(requestLog.map((entry) => entry.name), ["track_order"]);
  assert.equal(ordersForStore(prepared.store)[0].status, "PREPARING");

  const second = await setupOrder();
  const placedSecond = await approve(second, second.reference);
  const secondOrderId = placedSecond.body.order!.orderId;
  const request = await requestCancellation(second, secondOrderId);
  assert.equal(request.body.state, "cancellation_requested");
  const reference = request.body.approval!.approvalReference;
  const due = Date.parse(placedSecond.body.order!.placedAt) + placedSecond.body.order!.etaMinutes * 60_000 * 0.4;
  second.clock.now = new Date(due);
  const approveLog: CallLogEntry[] = [];
  const lateApprove = await approve(second, reference, { callLog: approveLog });
  assert.equal(lateApprove.res.status, 409);
  assert.equal(lateApprove.body.state, "failed");
  assert.equal(lateApprove.body.error?.code, "TOO_LATE_TO_CANCEL");
  assert.equal(lateApprove.body.trackedOrder?.status, "PREPARING");
  assert.deepEqual(approveLog.map((entry) => entry.name), ["cancel_order", "track_order"]);
  assert.equal(ordersForStore(second.store)[0].status, "PREPARING");

  const repeatLog: CallLogEntry[] = [];
  const repeat = await approve(second, reference, { callLog: repeatLog });
  assert.equal(repeat.res.status, 409);
  assert.equal(repeat.body.state, "failed");
  assert.equal(repeat.body.error?.code, "TOO_LATE_TO_CANCEL");
  assert.equal(repeat.body.trackedOrder?.status, "PREPARING");
  assert.equal(repeatLog.length, 0);
});

test("cancellation: cross-account orders, conversations and approval references are isolated", async () => {
  const prepared = await setupOrder();
  const placed = await approve(prepared, prepared.reference);
  const orderId = placed.body.order!.orderId;
  const request = await requestCancellation(prepared, orderId);
  const reference = request.body.approval!.approvalReference;

  const other = await signup(prepared.store, `other-cancel-${randomUUID().slice(0, 8)}@example.test`);
  const otherConversation = await prepared.conversations.create(other.userId, { intent: {}, lastSearch: null });
  const otherLog: CallLogEntry[] = [];
  const foreignOrder = await requestCancellation(prepared, orderId, {
    auth: other,
    conversationId: otherConversation.id,
    callLog: otherLog
  });
  assert.equal(foreignOrder.res.status, 404);
  assert.equal(foreignOrder.body.error?.code, "ORDER_NOT_FOUND");
  assert.equal(foreignOrder.body.approval, null);
  assert.deepEqual(otherLog.map((entry) => entry.name), ["track_order"]);
  assert.equal(ordersForStore(prepared.store)[0].status, "PLACED");

  const foreignApproval = await approve(prepared, reference, { auth: other });
  assert.equal(foreignApproval.res.status, 404);
  assert.equal(foreignApproval.body.error?.code, "APPROVAL_NOT_FOUND");
  assert.equal(ordersForStore(prepared.store)[0].status, "PLACED");

  const foreignConversationLog: CallLogEntry[] = [];
  const foreignConversation = await requestCancellation(prepared, orderId, {
    conversationId: otherConversation.id,
    callLog: foreignConversationLog
  });
  assert.equal(foreignConversation.res.status, 404);
  assert.equal(foreignConversation.body.error?.code, "CONVERSATION_NOT_FOUND");
  assert.equal(foreignConversationLog.length, 0);
  assert.equal(ordersForStore(prepared.store)[0].status, "PLACED");

  const badBody = await handleCancellationRequest(jsonPost("/api/chat/cancel", {
    conversationId: "bad",
    orderId
  }, { cookie: prepared.auth.cookie, "x-twiggy-view": prepared.auth.viewKey }), handlerDeps(prepared, []));
  assert.equal(badBody.status, 400);
  assert.equal((await badBody.json() as ApprovalResult).error?.code, "INVALID_INPUT");

  const wrongOrigin = await handleCancellationRequest(jsonPost("/api/chat/cancel", {
    conversationId: otherConversation.id,
    orderId
  }, { cookie: prepared.auth.cookie, "x-twiggy-view": prepared.auth.viewKey, origin: "https://evil.test" }), handlerDeps(prepared, []));
  assert.equal(wrongOrigin.status, 403);

  const own = await approve(prepared, reference);
  assert.equal(own.res.status, 200);
  assert.equal(own.body.state, "cancelled");
});

test("approval: credential cleanup runs on connection failure and no raw error or token leaks", async () => {
  const prepared = await setupOrder();
  const callLog: CallLogEntry[] = [];
  const tokens: string[] = [];
  let closes = 0;
  const failed = await approve(prepared, prepared.reference, {
    callLog,
    hooks: {
      onToken: (token) => tokens.push(token),
      onClose: () => { closes += 1; },
      failConnect: true
    }
  });
  assert.equal(failed.res.status, 503);
  assert.equal(failed.body.state, "failed");
  assert.equal(failed.body.error?.code, "APPROVAL_UNAVAILABLE");
  assert.equal(tokens.length, 1);
  assert.equal(closes, 1);
  assert.equal(await prepared.store.resolve(digest(tokens[0]), "PERSONAL"), null);
  assert.equal(callLog.length, 0);
  assert.equal(ordersForStore(prepared.store).length, 0);
  assertNoSecrets(failed.body, [tokens[0]]);

  const retryLog: CallLogEntry[] = [];
  const retry = await approve(prepared, prepared.reference, { callLog: retryLog });
  assert.equal(retry.res.status, 200);
  assert.equal(retry.body.state, "placed");
  assert.equal(ordersForStore(prepared.store).length, 1);
  assert.equal(retryLog.length, 1);
});

test("approval: cancellation approval expires and does not use a stale approval after ten minutes", async () => {
  const prepared = await setupOrder();
  const placed = await approve(prepared, prepared.reference);
  const orderId = placed.body.order!.orderId;
  const request = await requestCancellation(prepared, orderId);
  const reference = request.body.approval!.approvalReference;
  prepared.clock.now = new Date(Date.parse(request.body.approval!.expiresAt) + 1);
  const callLog: CallLogEntry[] = [];
  const expired = await approve(prepared, reference, { callLog });
  assert.equal(expired.res.status, 410);
  assert.equal(expired.body.state, "expired");
  assert.equal(expired.body.error?.code, "APPROVAL_EXPIRED");
  assert.equal(callLog.length, 0);
  assert.equal(ordersForStore(prepared.store)[0].status, "PLACED");
});
