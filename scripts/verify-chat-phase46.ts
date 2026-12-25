// Local Phase 4.6 check. Uses a mocked streaming LLM for chat preview, the real
// local MCP server over HTTP and the development Neon database. Approval and
// cancellation use the real HTTP routes and MCP client. No live OpenRouter request.
import "dotenv/config";
import assert from "node:assert/strict";
import { digest } from "../src/auth/credentials.ts";
import { handleChat } from "../src/chat/handler.ts";
import { createPrismaConversationStore } from "../src/chat/prisma-conversations.ts";
import { readChatSse } from "../src/chat/sse.ts";
import { createPrismaApprovalStore } from "../src/approvals/prisma-store.ts";
import { accounts } from "../src/lib/accounts.ts";
import { getPrisma } from "../src/lib/prisma.ts";
import { createMcpClient, type McpClient } from "../src/mcp/client.ts";

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid local port");
const origin = "http://127.0.0.1:" + port;

const dbUrl = process.env.DATABASE_URL;
assert.ok(dbUrl, "DATABASE_URL must be configured");
const db = new URL(dbUrl);
console.log("Database target:", db.hostname, db.pathname.replace(/^\//, ""));
assert.ok(db.hostname.startsWith("ep-dark-leaf-birkh0kn"), "This check must use the development database only");

type Auth = { email: string; cookie: string; viewKey: string; userId: string };
type MockToolCall = { id: string; name: string; argumentChunks: string[] };
type MockRound = { toolCalls?: MockToolCall[]; textChunks?: string[] };

function frame(choice: Record<string, unknown>): string {
  return "data: " + JSON.stringify({
    id: "phase46-mock",
    model: "nvidia/nemotron-3.5-super-vl:free",
    choices: [{ index: 0, ...choice }]
  }) + "\n\n";
}

function payloadForRound(round: MockRound): string {
  let out = "";
  for (const text of round.textChunks ?? []) {
    out += frame({ delta: { content: text }, finish_reason: null });
  }
  for (let index = 0; index < (round.toolCalls ?? []).length; index += 1) {
    const call = round.toolCalls![index];
    for (let part = 0; part < call.argumentChunks.length; part += 1) {
      const functionPart: Record<string, string> = { arguments: call.argumentChunks[part] };
      if (part === 0) functionPart.name = call.name;
      const toolPart: Record<string, unknown> = { index, function: functionPart };
      if (part === 0) {
        toolPart.id = call.id;
        toolPart.type = "function";
      }
      out += frame({ delta: { tool_calls: [toolPart] }, finish_reason: null });
    }
  }
  out += frame({
    delta: {},
    finish_reason: round.toolCalls && round.toolCalls.length > 0 ? "tool_calls" : "stop"
  });
  out += "data: [DONE]\n\n";
  return out;
}

function mockStreamingLlm(rounds: MockRound[], capture: unknown[]): typeof fetch {
  let index = 0;
  return async (_input, init) => {
    const request = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { stream?: boolean };
    assert.equal(request.stream, true, "local verification must exercise provider streaming");
    capture.push(request);
    const round = rounds[Math.min(index, rounds.length - 1)];
    index += 1;
    const bytes = new TextEncoder().encode(payloadForRound(round));
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        controller.enqueue(bytes.slice(offset, offset + 17));
        offset += 17;
      }
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
}

const conversationStore = createPrismaConversationStore();
const approvalStore = createPrismaApprovalStore();
const env = {
  ...process.env,
  LLM_PROVIDER: "openrouter",
  LLM_API_KEY: "sk-or-v1-phase46-offline-mock-only-000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: origin + "/mcp"
};

async function signup(email: string): Promise<Auth> {
  const res = await fetch(origin + "/api/auth/signup", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Phase 46 Local Check",
      email,
      password: "offline test passphrase",
      city: "Bengaluru",
      deliveryAddress: "Phase 46 Test Lane 1",
      diet: "veg",
      allergens: ["peanut"],
      budget: 5000,
      maxDeliveryMinutes: 60
    }),
    redirect: "error"
  });
  assert.equal(res.status, 200, "signup must succeed");
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const body = await res.json() as { user: { viewKey: string } };
  const user = await getPrisma().user.findUnique({ where: { email }, select: { id: true } });
  assert.ok(user?.id);
  return { email, cookie, viewKey: body.user.viewKey, userId: user.id };
}

async function api(auth: Auth, path: string, body?: object) {
  const res = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin,
      cookie: auth.cookie,
      "x-twiggy-view": auth.viewKey,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: "error"
  });
  const data = await res.json() as Record<string, unknown>;
  return { res, status: res.status, data };
}

type ChatEvent = { type: string; [key: string]: unknown };

async function streamTurn(
  auth: Auth,
  message: string,
  conversationId: string | undefined,
  rounds: MockRound[],
  capture: unknown[],
  mcpNames: string[]
) {
  const tokens: string[] = [];
  let closes = 0;
  const request = new Request(origin + "/api/chat", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      accept: "text/event-stream",
      cookie: auth.cookie,
      "x-twiggy-view": auth.viewKey
    },
    body: JSON.stringify({ message, ...(conversationId ? { conversationId } : {}) })
  });
  const res = await handleChat(request, {
    store: accounts,
    conversationStore,
    approvalStore,
    env,
    fetchImpl: mockStreamingLlm(rounds, capture),
    createMcpClient: (options) => {
      tokens.push(options.token);
      const inner: McpClient = createMcpClient({ ...options, fetchImpl: undefined });
      return {
        connect: (signal) => inner.connect(signal),
        listTools: (signal) => inner.listTools(signal),
        close: async () => {
          closes += 1;
          await inner.close();
        },
        callTool: async (name, args, signal) => {
          mcpNames.push(name);
          return inner.callTool(name, args, signal);
        }
      };
    }
  });
  assert.equal(res.status, 200, "streaming chat must start with HTTP 200");
  assert.equal(res.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.ok(res.body);
  const events: ChatEvent[] = [];
  for await (const event of readChatSse(res.body)) events.push(event as unknown as ChatEvent);
  assert.equal(eventCount(events, "done"), 1, "normal stream must end with one done event");
  assert.equal(closes, 1, "MCP client must close once after the turn");
  assert.equal(tokens.length, 1, "one delegated credential per chat turn");
  assert.equal(await accounts.resolve(digest(tokens[0]), "PERSONAL"), null, "chat delegated credential must be revoked");
  return events;
}

function eventCount(events: ChatEvent[], type: string) {
  return events.filter((event) => event.type === type).length;
}

function eventsText(events: ChatEvent[]) {
  return JSON.stringify(events);
}

function eventRecord(events: ChatEvent[], type: string) {
  return events.find((event) => event.type === type) as Record<string, unknown> | undefined;
}

function secretSafe(value: unknown) {
  const text = JSON.stringify(value);
  assert.doesNotMatch(text, /pat_[\w-]{43}|sk-or-|Bearer\s+\S+/);
  assert.doesNotMatch(text, /ord_[A-Za-z0-9_-]{43}/);
  assert.doesNotMatch(text, /Phase 46 Test Lane 1/);
  assert.equal(text.includes("\"confirmationId\""), false);
  assert.equal(text.includes("\"secondApprovalId\""), false);
  assert.equal(text.includes("\"idempotencyKey\""), false);
}

type DishOption = { dishId: string; pricePaise: number };

async function searchDish(auth: Auth, capture: unknown[], mcpNames: string[]) {
  const events = await streamTurn(
    auth,
    "Find vegetarian food without peanuts within 60 minutes.",
    undefined,
    [
      { toolCalls: [{ id: "s1", name: "search_restaurants", argumentChunks: ["{}"] }] },
      { textChunks: ["Found eligible vegetarian dishes."] }
    ],
    capture,
    mcpNames
  );
  const started = eventRecord(events, "conversation_started");
  const conversationId = started?.conversationId;
  assert.equal(typeof conversationId, "string");
  const completed = events.find((event) => event.type === "tool_completed" && event.tool === "search_restaurants");
  assert.ok(completed && typeof completed.summary === "string", "search tool must complete");
  const summary = completed.summary as string;
  const dishes: DishOption[] = [];
  for (const match of summary.matchAll(/\(D(\d{4})\):\s*₹([\d.]+)/g)) {
    dishes.push({ dishId: "D" + match[1], pricePaise: Math.round(Number(match[2]) * 100) });
  }
  assert.ok(dishes.length > 0, "real search must return an eligible dish");
  return { conversationId: conversationId as string, dishes };
}

async function getCart(auth: Auth) {
  let result = await api(auth, "/api/cart");
  for (let attempt = 0; attempt < 3 && result.status === 503; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    result = await api(auth, "/api/cart");
  }
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result;
}

async function addDish(auth: Auth, conversationId: string, dish: DishOption, quantity: number, capture: unknown[], mcpNames: string[]) {
  const events = await streamTurn(
    auth,
    "Add " + quantity + " of " + dish.dishId + " to my cart.",
    conversationId,
    [
      {
        toolCalls: [{
          id: "a1",
          name: "add_to_cart",
          argumentChunks: [JSON.stringify({ dishId: dish.dishId, quantity })]
        }]
      },
      { textChunks: ["Added the items to your cart."] }
    ],
    capture,
    mcpNames
  );
  const completed = events.find((event) => event.type === "tool_completed" && event.tool === "add_to_cart");
  assert.ok(completed, "real add_to_cart must complete");
  const cartEvent = eventRecord(events, "cart_updated");
  assert.ok(cartEvent && typeof cartEvent.cart === "object");
  const cart = cartEvent.cart as { version: number; items: { dishId: string; quantity: number }[]; problem: unknown };
  assert.equal(cart.problem, null);
  assert.equal(cart.items[0].dishId, dish.dishId);
  assert.equal(cart.items[0].quantity, quantity);
  const restCart = await getCart(auth);
  const current = restCart.data.cart as { version: number; items: { dishId: string; quantity: number }[] };
  assert.equal(current.version, cart.version);
  assert.equal(current.items[0].quantity, quantity);
  return cart.version;
}

async function previewOrder(auth: Auth, conversationId: string, capture: unknown[], mcpNames: string[]) {
  const before = capture.length;
  const events = await streamTurn(
    auth,
    "Preview my order.",
    conversationId,
    [
      { toolCalls: [{ id: "p1", name: "preview_order", argumentChunks: ["{}"] }] },
      { textChunks: ["Your order preview is ready for approval."] }
    ],
    capture,
    mcpNames
  );
  const previewEvent = eventRecord(events, "preview_ready");
  assert.ok(previewEvent && typeof previewEvent.preview === "object", "preview_ready must be emitted");
  const preview = previewEvent.preview as {
    approvalReference: string;
    approvalStage: string;
    readyForApproval: boolean;
    problem: unknown;
    confirmationsNeeded: number;
    totalRupees: string;
    cartVersion: number;
    items: { dishId: string; quantity: number }[];
    expiresAt: string;
    restaurant: { restaurantId: string; name: string };
    etaMinutes: number;
  };
  assert.equal(preview.readyForApproval, true);
  assert.equal(preview.problem, null);
  assert.equal(preview.approvalStage, "awaiting_approval");
  assert.match(preview.approvalReference, /^apr_[\w-]{43}$/);
  assert.ok(preview.restaurant.restaurantId && preview.restaurant.name);
  assert.ok(preview.items.length > 0 && preview.totalRupees && preview.etaMinutes > 0);
  assert.ok(preview.cartVersion >= 1 && preview.expiresAt);
  const previewTurnModel = JSON.stringify(capture.slice(before));
  assert.equal(previewTurnModel.includes(preview.approvalReference), false, "model must not receive the approval reference");
  assert.doesNotMatch(previewTurnModel, /apr_[\w-]{43}|ord_[\w-]{43}/);
  assert.doesNotMatch(eventsText(events), /ord_[A-Za-z0-9_-]{43}|confirmationId|secondApprovalId|idempotencyKey|Phase 46 Test Lane 1/i);
  return preview;
}

async function approveHttp(auth: Auth, reference: string, extra: Record<string, unknown> = {}) {
  const result = await api(auth, "/api/chat/approve", { approvalReference: reference, ...extra });
  assert.match(result.res.headers.get("cache-control") ?? "", /private, no-store/);
  return result;
}

async function orderHistory(auth: Auth) {
  const history = await api(auth, "/api/orders");
  assert.equal(history.status, 200);
  return history.data.orders as { id: string; status: string }[];
}

async function orderDetail(auth: Auth, orderId: string) {
  const detail = await api(auth, "/api/orders/" + orderId);
  assert.equal(detail.status, 200);
  return (detail.data.order ?? detail.data) as {
    id: string;
    status: string;
    canCancel?: boolean;
    timeline: { status: string; at: string | null }[];
    deliveryAddress?: string;
  };
}

async function verifySingleOrderWorkflow() {
  const email = "phase46-single-" + Date.now() + "@example.test";
  const auth = await signup(email);
  const capture: unknown[] = [];
  const mcpNames: string[] = [];
  const search = await searchDish(auth, capture, mcpNames);
  const dish = search.dishes.find((option) => option.pricePaise <= 500000);
  assert.ok(dish);
  await addDish(auth, search.conversationId, dish, 1, capture, mcpNames);
  const preview = await previewOrder(auth, search.conversationId, capture, mcpNames);
  assert.equal(preview.confirmationsNeeded, 1);
  assert.equal(preview.items[0].dishId, dish.dishId);
  assert.equal(preview.items[0].quantity, 1);
  assert.equal((await orderHistory(auth)).length, 0, "preview must create no order");
  assert.ok(mcpNames.includes("search_restaurants") && mcpNames.includes("add_to_cart") && mcpNames.includes("preview_order"));
  assert.doesNotMatch(JSON.stringify(capture), /apr_[\w-]{43}|ord_[\w-]{43}|Phase 46 Test Lane 1/);
  console.log("PASS A-D Search, add, real preview, approval metadata and zero orders before approval");

  const placed = await approveHttp(auth, preview.approvalReference);
  assert.equal(placed.status, 200, JSON.stringify(placed.data));
  assert.equal(placed.data.state, "placed");
  assert.equal(placed.data.replayed, false);
  secretSafe(placed.data);
  const receipt = placed.data.order as { orderId: string; totalRupees: string; status: string; replayed: boolean };
  assert.equal(receipt.totalRupees, preview.totalRupees);
  assert.equal(receipt.status, "PLACED");
  assert.equal(receipt.replayed, false);
  const history = await orderHistory(auth);
  assert.equal(history.length, 1, "exactly one simulated order must exist");
  assert.equal(history[0].id, receipt.orderId);
  console.log("PASS E-F Authenticated approval created exactly one simulated order");

  const repeat = await approveHttp(auth, preview.approvalReference);
  assert.equal(repeat.status, 200);
  assert.equal(repeat.data.state, "placed");
  assert.equal(repeat.data.replayed, true);
  secretSafe(repeat.data);
  assert.equal((repeat.data.order as { orderId: string }).orderId, receipt.orderId);
  assert.equal((await orderHistory(auth)).length, 1, "repeat approval must not duplicate the order");
  console.log("PASS G-H Repeat approval replayed the same receipt and created no duplicate");

  const cart = await getCart(auth);
  const cartData = cart.data.cart as { itemCount?: number; items?: unknown[] };
  assert.equal(cartData.itemCount ?? cartData.items?.length ?? 0, 0, "shared cart must be empty after placement");
  console.log("PASS I Shared cart is empty after checkout");

  const tracked = await orderDetail(auth, receipt.orderId);
  assert.equal(tracked.status, "PLACED");
  assert.equal(tracked.timeline.length > 0, true);
  const request = await api(auth, "/api/chat/cancel", {
    conversationId: search.conversationId,
    orderId: receipt.orderId
  });
  assert.equal(request.status, 200, JSON.stringify(request.data));
  assert.equal(request.data.state, "cancellation_requested");
  secretSafe(request.data);
  const cancelApproval = request.data.approval as { approvalReference: string; currentStage: string; kind: string };
  assert.equal(cancelApproval.kind, "cancellation");
  assert.equal(cancelApproval.currentStage, "cancellation_requested");
  assert.match(cancelApproval.approvalReference, /^apr_[\w-]{43}$/);
  const stillPlaced = await orderDetail(auth, receipt.orderId);
  assert.equal(stillPlaced.status, "PLACED", "requesting cancellation must not cancel before approval");
  console.log("PASS J-L Tracked the order, requested cancellation and confirmed no early cancellation");

  const cancelled = await approveHttp(auth, cancelApproval.approvalReference);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  assert.equal(cancelled.data.state, "cancelled");
  assert.equal(cancelled.data.replayed, false);
  secretSafe(cancelled.data);
  const cancelledOrder = cancelled.data.trackedOrder as { status: string; canCancel: boolean; timeline: { status: string }[] };
  assert.equal(cancelledOrder.status, "CANCELLED");
  assert.equal(cancelledOrder.canCancel, false);
  assert.equal(cancelledOrder.timeline.filter((event) => event.status === "CANCELLED").length, 1);
  const actual = await orderDetail(auth, receipt.orderId);
  assert.equal(actual.status, "CANCELLED");
  assert.equal(actual.timeline.filter((event) => event.status === "CANCELLED").length, 1);
  console.log("PASS M-N Cancellation approval produced the actual CANCELLED status");

  const repeatCancel = await approveHttp(auth, cancelApproval.approvalReference);
  assert.equal(repeatCancel.status, 200);
  assert.equal(repeatCancel.data.state, "cancelled");
  assert.equal(repeatCancel.data.replayed, true);
  const again = await api(auth, "/api/chat/cancel", {
    conversationId: search.conversationId,
    orderId: receipt.orderId
  });
  assert.equal(again.status, 200);
  assert.equal(again.data.state, "cancelled");
  assert.equal(again.data.replayed, true);
  const finalOrder = await orderDetail(auth, receipt.orderId);
  assert.equal(finalOrder.timeline.filter((event) => event.status === "CANCELLED").length, 1, "one cancellation event only");
  const finalHistory = await orderHistory(auth);
  assert.equal(finalHistory.length, 1);
  console.log("PASS O-P Repeated cancellation stayed cancelled with one timeline event");
  return { auth, orderId: receipt.orderId };
}

async function verifyHighValueWorkflow() {
  const email = "phase46-high-" + Date.now() + "@example.test";
  const auth = await signup(email);
  const capture: unknown[] = [];
  const mcpNames: string[] = [];
  const search = await searchDish(auth, capture, mcpNames);
  let selected: { dish: DishOption; quantity: number } | undefined;
  for (const dish of search.dishes) {
    const quantity = Math.floor(200000 / dish.pricePaise) + 1;
    if (quantity >= 2 && quantity <= 100 && quantity * dish.pricePaise <= 500000) {
      selected = { dish, quantity };
      break;
    }
  }
  assert.ok(selected, "catalogue must have an eligible dish for a high-value simulated order");
  await addDish(auth, search.conversationId, selected.dish, selected.quantity, capture, mcpNames);
  const preview = await previewOrder(auth, search.conversationId, capture, mcpNames);
  assert.equal(preview.confirmationsNeeded, 2);
  assert.equal(preview.items[0].quantity, selected.quantity);
  assert.equal((await orderHistory(auth)).length, 0);
  console.log("PASS High-value preview requires two approvals and created no order");

  const premature = await approveHttp(auth, preview.approvalReference, { confirmSecond: true });
  assert.equal(premature.status, 409, JSON.stringify(premature.data));
  assert.equal(premature.data.state, "awaiting_approval");
  assert.equal((premature.data.error as { code: string }).code, "SECOND_APPROVAL_NOT_READY");
  assert.equal(premature.data.order, null);
  assert.equal((await orderHistory(auth)).length, 0, "premature second confirmation must create zero orders");
  console.log("PASS High-value premature second confirmation was rejected without an order");

  const first = await approveHttp(auth, preview.approvalReference);
  assert.equal(first.status, 202, JSON.stringify(first.data));
  assert.equal(first.data.state, "awaiting_second_approval");
  assert.equal(first.data.order, null);
  assert.equal((first.data.approval as { currentStage: string }).currentStage, "awaiting_second_approval");
  secretSafe(first.data);
  assert.equal((await orderHistory(auth)).length, 0, "first approval must create zero orders");
  console.log("PASS High-value first approval created zero orders and returned a safe second-approval state");

  const duplicateFirst = await approveHttp(auth, preview.approvalReference);
  assert.equal(duplicateFirst.status, 202, JSON.stringify(duplicateFirst.data));
  assert.equal(duplicateFirst.data.state, "awaiting_second_approval");
  assert.equal(duplicateFirst.data.replayed, true);
  assert.equal(duplicateFirst.data.order, null);
  assert.equal((await orderHistory(auth)).length, 0, "repeated first approval must create zero orders");
  console.log("PASS High-value repeated first approval still created zero orders");

  const second = await approveHttp(auth, preview.approvalReference, { confirmSecond: true });
  assert.equal(second.status, 200, JSON.stringify(second.data));
  assert.equal(second.data.state, "placed");
  assert.equal(second.data.replayed, false);
  secretSafe(second.data);
  const receipt = second.data.order as { orderId: string; totalRupees: string };
  assert.equal(receipt.totalRupees, preview.totalRupees);
  assert.equal((await orderHistory(auth)).length, 1, "second approval must create exactly one order");
  console.log("PASS High-value second explicit approval created exactly one order");

  const repeat = await approveHttp(auth, preview.approvalReference);
  assert.equal(repeat.status, 200);
  assert.equal(repeat.data.state, "placed");
  assert.equal(repeat.data.replayed, true);
  assert.equal((repeat.data.order as { orderId: string }).orderId, receipt.orderId);
  assert.equal((await orderHistory(auth)).length, 1, "repeat high-value approval must not duplicate the order");
  console.log("PASS High-value repeated final approval created no duplicate");
  return { auth, orderId: receipt.orderId };
}

const single = await verifySingleOrderWorkflow();
const high = await verifyHighValueWorkflow();

const userIds = [single.auth.userId, high.auth.userId];
const prisma = getPrisma();
const [approvals, orders, previews, conversations, activeChatTokens, totalChatTokens, messages] = await Promise.all([
  prisma.chatApproval.count({ where: { userId: { in: userIds } } }),
  prisma.order.count({ where: { userId: { in: userIds } } }),
  prisma.orderPreview.count({ where: { userId: { in: userIds } } }),
  prisma.conversation.count({ where: { userId: { in: userIds } } }),
  prisma.accessToken.count({ where: { userId: { in: userIds }, label: "Genie chat", revokedAt: null } }),
  prisma.accessToken.count({ where: { userId: { in: userIds }, label: "Genie chat" } }),
  prisma.conversationMessage.count({ where: { conversation: { userId: { in: userIds } } } })
]);
assert.equal(activeChatTokens, 0, "no delegated MCP credential may remain active");
console.log("Test accounts left in development DB:", single.auth.email + ", " + high.auth.email);
console.log("Side effects:", JSON.stringify({
  accounts: 2, orders, approvals, previews, conversations, messages,
  delegatedTokensCreated: totalChatTokens, activeDelegatedTokens: activeChatTokens,
  singleOrderStatus: "CANCELLED", highOrderStatus: "PLACED"
}));
console.log("PASS Local mocked-LLM/real-MCP/development-database Phase 4.6 workflow complete");
console.log("Live OpenRouter requests: 0. Simulated orders created: 2 (one CANCELLED, one PLACED).");
await prisma.$disconnect();
process.exit(0);
