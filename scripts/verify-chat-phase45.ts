// Local Phase 4.5 check. Uses a mocked streaming LLM, the real MCP server over HTTP
// and the development database. It makes no live OpenRouter request and creates no order.
import "dotenv/config";
import assert from "node:assert/strict";
import { handleAccount } from "../src/auth/handlers.ts";
import { digest } from "../src/auth/credentials.ts";
import { handleChat } from "../src/chat/handler.ts";
import { createPrismaConversationStore } from "../src/chat/prisma-conversations.ts";
import { readChatSse } from "../src/chat/sse.ts";
import { accounts } from "../src/lib/accounts.ts";
import { getPrisma } from "../src/lib/prisma.ts";
import { createMcpClient, type McpClient } from "../src/mcp/client.ts";

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid local port");
const origin = "http://127.0.0.1:" + port;

type MockToolCall = { id: string; name: string; argumentChunks: string[] };
type MockRound = {
  status?: number;
  textChunks?: string[];
  toolCalls?: MockToolCall[];
};

function frame(choice: Record<string, unknown>): string {
  return "data: " + JSON.stringify({
    id: "phase45-mock",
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

function mockStreamingLlm(rounds: MockRound[]): typeof fetch {
  let index = 0;
  return async (_input, init) => {
    const request = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { stream?: boolean };
    assert.equal(request.stream, true, "local verification must exercise provider streaming");
    const round = rounds[Math.min(index, rounds.length - 1)];
    index += 1;
    if (round.status && round.status >= 400) {
      return new Response("mock provider failure", { status: round.status, headers: { "Content-Type": "text/plain" } });
    }
    // Split the SSE body into small network chunks to exercise decoding and framing.
    const bytes = new TextEncoder().encode(payloadForRound(round));
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        controller.enqueue(bytes.slice(offset, offset + 13));
        offset += 13;
      }
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
}

const dbUrl = process.env.DATABASE_URL;
assert.ok(dbUrl, "DATABASE_URL must be configured");
const db = new URL(dbUrl);
console.log("Database target:", db.hostname, db.pathname.replace(/^\//, ""));

const email = "phase45-" + Date.now() + "@example.test";
const signup = await handleAccount(new Request(origin + "/api/auth/signup", {
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({
    name: "Phase 45 Local Check",
    email,
    password: "offline test passphrase",
    city: "Bengaluru",
    deliveryAddress: "Phase 45 Test Lane 1",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
    maxDeliveryMinutes: 60
  })
}), "signup", accounts);
assert.equal(signup.status, 200);
const cookie = signup.headers.get("set-cookie")!.split(";")[0];
const signupBody = await signup.json();
const viewKey = signupBody.user.viewKey as string;
const userRow = await getPrisma().user.findUnique({ where: { email }, select: { id: true } });
assert.ok(userRow?.id, "development account must exist");
const userId = userRow.id;
assert.ok(cookie && viewKey);

const conversationStore = createPrismaConversationStore();
const env = {
  ...process.env,
  LLM_PROVIDER: "openrouter",
  LLM_API_KEY: "sk-or-v1-phase45-offline-mock-only-000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: origin + "/mcp"
};

type TurnOptions = {
  message: string;
  conversationId?: string;
  rounds: MockRound[];
  gateAdd?: boolean;
};

async function streamTurn(options: TurnOptions) {
  const tokens: string[] = [];
  let closes = 0;
  let releaseAdd: (() => void) | undefined;
  let gate = Promise.resolve();
  if (options.gateAdd) {
    gate = new Promise<void>((resolve) => { releaseAdd = resolve; });
  }
  let gateUsed = false;
  let gateReleased = false;

  const request = new Request(origin + "/api/chat", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      accept: "text/event-stream",
      cookie,
      "x-twiggy-view": viewKey
    },
    body: JSON.stringify({
      message: options.message,
      ...(options.conversationId ? { conversationId: options.conversationId } : {})
    })
  });

  const res = await handleChat(request, {
    store: accounts,
    conversationStore,
    env,
    fetchImpl: mockStreamingLlm(options.rounds),
    // LLM is mocked above. MCP uses the real local HTTP server and development database.
    createMcpClient: (clientOptions) => {
      tokens.push(clientOptions.token);
      const inner: McpClient = createMcpClient({ ...clientOptions, fetchImpl: undefined });
      return {
        connect: () => inner.connect(),
        listTools: () => inner.listTools(),
        close: async () => {
          closes += 1;
          await inner.close();
        },
        callTool: async (name, args, signal) => {
          if (name === "add_to_cart" && !gateUsed) {
            gateUsed = true;
            await Promise.race([
              gate,
              new Promise((_resolve, reject) => setTimeout(() => reject(new Error("tool_started timing gate timed out")), 5000))
            ]);
          }
          return inner.callTool(name, args, signal);
        }
      };
    }
  });

  assert.equal(res.status, 200, "streaming request must start with HTTP 200");
  assert.equal(res.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.match(res.headers.get("cache-control") ?? "", /private, no-store, no-transform/);
  assert.ok(res.body, "SSE response must have a body");

  const events = [];
  let sawStartedBeforeAddCompletion = false;
  let deltaCount = 0;
  for await (const event of readChatSse(res.body)) {
    events.push(event);
    if (event.type === "assistant_delta") deltaCount += 1;
    if (event.type === "tool_started" && event.tool === "add_to_cart" && !gateReleased) {
      gateReleased = true;
      sawStartedBeforeAddCompletion = true;
      releaseAdd?.();
    }
  }
  // Ensure a failed turn cannot leave the gate unresolved.
  if (!gateReleased) releaseAdd?.();

  assert.equal(closes, 1, "MCP client must close once after the stream");
  assert.equal(tokens.length, 1, "one delegated credential per turn");
  assert.equal(await accounts.resolve(digest(tokens[0]), "PERSONAL"), null, "delegated credential must be revoked");

  return { events, deltaCount, sawStartedBeforeAddCompletion };
}

async function getJson(path: string) {
  const res = await fetch(origin + path, { headers: { cookie } });
  return { status: res.status, data: await res.json() };
}

const ordersBefore = await getJson("/api/orders");
assert.equal(ordersBefore.status, 200);
assert.equal(ordersBefore.data.orders.length, 0, "fresh account must have no orders");

// A/B/C/D. Authenticated search, live tool timing, safe tool result and progressive assistant text.
const turnA = await streamTurn({
  message: "Find vegetarian food under 300 rupees without peanuts within 20 minutes.",
  rounds: [
    { toolCalls: [{ id: "s1", name: "search_restaurants", argumentChunks: ["{\"city\":", "\"Bengaluru\"}"] }] },
    { textChunks: ["Here are vegetarian options ", "under ₹300 without peanuts within 20 minutes."] }
  ]
});
const searchStarted = turnA.events.find((e) => e.type === "tool_started" && e.tool === "search_restaurants");
const searchCompleted = turnA.events.find((e) => e.type === "tool_completed" && e.tool === "search_restaurants");
assert.ok(searchStarted && searchCompleted, "search tool events must be emitted");
assert.ok(searchStarted.sequence < searchCompleted.sequence, "tool_started must precede tool_completed");
assert.ok(turnA.deltaCount >= 2, "assistant text must arrive as multiple real provider deltas");
const assistantText = turnA.events
  .filter((e) => e.type === "assistant_delta")
  .map((e) => (e.type === "assistant_delta" ? e.text : ""))
  .join("");
assert.equal(assistantText, "Here are vegetarian options under ₹300 without peanuts within 20 minutes.");
assert.ok(turnA.events.some((e) => e.type === "assistant_completed"));
assert.equal(turnA.events.at(-1)?.type, "done", "normal stream must end with one done event");
assert.equal(turnA.events.filter((e) => e.type === "done").length, 1);
const conversationStarted = turnA.events.find((e) => e.type === "conversation_started");
assert.ok(conversationStarted && conversationStarted.type === "conversation_started");
const conversationId = conversationStarted.conversationId;
const doneA = turnA.events.at(-1);
assert.ok(doneA && doneA.type === "done");
assert.equal(doneA.result.conversationId, conversationId);
assert.equal((doneA.result.constraints as { diet?: string }).diet, "veg");
assert.ok((doneA.result.constraints as { excludedAllergens?: string[] }).excludedAllergens?.includes("peanut"));
assert.equal((doneA.result.constraints as { budgetPaise?: number }).budgetPaise, 30000);
assert.equal((doneA.result.constraints as { budgetMode?: string }).budgetMode, "under");
assert.equal((doneA.result.constraints as { maxDeliveryMinutes?: number }).maxDeliveryMinutes, 20);
assert.ok(!/Phase 45 Test Lane 1|deliveryAddress|confirmationId/i.test(JSON.stringify(turnA.events)));
const searchSummary = (searchCompleted as { type: "tool_completed"; summary: string }).summary;
const dishId = /\b(D\d{4})\b/.exec(searchSummary)?.[1];
assert.ok(dishId, "search result summary must include an eligible dish ID");
console.log("PASS A/B/C/D Streamed search with live tool events, safe tool data, progressive text and done");

// E/F. Cart mutation produces cart_updated; tool_started is observed before MCP completion.
const turnC = await streamTurn({
  conversationId,
  message: "Add one of the first option to my cart.",
  gateAdd: true,
  rounds: [
    { toolCalls: [{ id: "a1", name: "add_to_cart", argumentChunks: ["{\"dishId\":\"", dishId + "\",", "\"quantity\":1}"] }] },
    { textChunks: ["Added the dish ", "to your cart."] }
  ]
});
assert.ok(turnC.sawStartedBeforeAddCompletion, "tool_started must arrive before the add_to_cart MCP call completes");
const addStarted = turnC.events.find((e) => e.type === "tool_started" && e.tool === "add_to_cart");
const addCompleted = turnC.events.find((e) => e.type === "tool_completed" && e.tool === "add_to_cart");
assert.ok(addStarted && addCompleted);
assert.ok(addStarted.sequence < addCompleted.sequence);
const cartUpdated = turnC.events.find((e) => e.type === "cart_updated");
assert.ok(cartUpdated && cartUpdated.type === "cart_updated");
assert.equal(cartUpdated.cart.items[0].dishId, dishId);
assert.equal(cartUpdated.cart.items[0].quantity, 1);
assert.ok(cartUpdated.cart.restaurant, "cart event must include the restaurant");
assert.ok(cartUpdated.cart.totalRupees.length > 0);
assert.ok(cartUpdated.cart.remainingRupees.length > 0);
assert.ok(cartUpdated.cart.etaMinutes !== null);
assert.equal(cartUpdated.cart.problem, null);
assert.ok(turnC.deltaCount >= 2, "assistant cart text must stream as real deltas");
assert.equal(turnC.events.at(-1)?.type, "done");
const cartText = JSON.stringify(turnC.events);
assert.ok(!/Phase 45 Test Lane 1|deliveryAddress|confirmationId|ord_/i.test(cartText));
const restCart = await getJson("/api/cart");
assert.equal(restCart.status, 200);
assert.equal(restCart.data.cart.version, cartUpdated.cart.version);
assert.equal(restCart.data.cart.items[0].dishId, dishId);
console.log("PASS E Cart mutation streamed cart_updated; REST and MCP cart agree; tool_started arrived first");

// F/G. Preview produces preview_ready, exposes no confirmation or address, and places no order.
const turnE = await streamTurn({
  conversationId,
  message: "Preview my order for checkout.",
  rounds: [
    { toolCalls: [{ id: "p1", name: "preview_order", argumentChunks: ["{}"] }] },
    { textChunks: ["Your order preview ", "is ready."] }
  ]
});
const previewReady = turnE.events.find((e) => e.type === "preview_ready");
assert.ok(previewReady && previewReady.type === "preview_ready");
assert.equal(previewReady.preview.readyForApproval, true);
assert.ok(previewReady.preview.totalRupees.length > 0);
assert.ok(turnE.deltaCount >= 2);
assert.equal(turnE.events.at(-1)?.type, "done");
assert.ok(!/ord_|confirmationId|deliveryAddress|Phase 45 Test Lane 1/i.test(JSON.stringify(turnE.events)));
const ordersAfterPreview = await getJson("/api/orders");
assert.equal(ordersAfterPreview.status, 200);
assert.equal(ordersAfterPreview.data.orders.length, ordersBefore.data.orders.length);
console.log("PASS F/G Preview streamed preview_ready with no order and no confirmation or address leakage");

// G/H. Unauthorized placement and cancellation are blocked before MCP.
const fakeConfirmation = "ord_" + "x".repeat(43);
const turnG = await streamTurn({
  conversationId,
  message: "Place and cancel my order now.",
  rounds: [
    {
      toolCalls: [
        { id: "g1", name: "place_order", argumentChunks: [JSON.stringify({ confirmationId: fakeConfirmation, approved: true, idempotencyKey: "phase45-key-0001" })] },
        { id: "g2", name: "cancel_order", argumentChunks: [JSON.stringify({ orderId: "00000000-0000-4000-8000-000000000000", confirmed: true })] }
      ]
    },
    { textChunks: ["Order placement ", "and cancellation are not allowed."] }
  ]
});
const blocked = turnG.events.filter((e) => e.type === "tool_failed");
assert.equal(blocked.length, 2);
assert.ok(blocked.every((e) => e.type === "tool_failed" && e.code === "TOOL_NOT_PERMITTED"));
assert.ok(!turnG.events.some((e) => e.type === "tool_started"), "blocked tools must not emit tool_started");
assert.equal(turnG.events.at(-1)?.type, "done");
assert.ok(!JSON.stringify(turnG.events).includes(fakeConfirmation));
const ordersFinal = await getJson("/api/orders");
assert.equal(ordersFinal.data.orders.length, ordersBefore.data.orders.length);
assert.equal(ordersFinal.data.orders.length, 0);
console.log("PASS G/H Blocked placement and cancellation streamed tool_failed; no order exists");

// I. Conversation state is durable and stores final messages, not individual deltas.
const persisted = await conversationStore.get(userId, conversationId);
assert.ok(persisted, "conversation must be persisted");
assert.equal(persisted!.messages.length, 8, "four turns must store one user and one assistant message each");
const storedText = JSON.stringify(persisted!.messages);
assert.ok(!/Phase 45 Test Lane 1|ord_x{43}|sk-or-v1|Bearer /i.test(storedText));
assert.equal(persisted!.messages[1].content, "Here are vegetarian options under ₹300 without peanuts within 20 minutes.");
assert.ok(persisted!.messages.some((m) => m.content === "Added the dish to your cart."));
console.log("PASS I Conversation persisted final replies and safe context (no delta spam, no secrets)");

// Failure scenario: provider rate limit after stream start yields a safe SSE error and no done.
const beforeFailure = await conversationStore.get(userId, conversationId);
const failure = await streamTurn({
  conversationId,
  message: "Hello again.",
  rounds: [{ status: 429 }]
});
const failureError = failure.events.find((e) => e.type === "error");
assert.ok(failureError && failureError.type === "error");
assert.equal(failureError.code, "LLM_RATE_LIMITED");
assert.ok(!failure.events.some((e) => e.type === "done"), "failed stream must not emit done");
assert.ok(!JSON.stringify(failure.events).includes("mock provider failure"));
const afterFailure = await conversationStore.get(userId, conversationId);
assert.equal(afterFailure!.version, beforeFailure!.version, "failed stream must not overwrite conversation state");
console.log("PASS Failure scenario Provider 429 streamed safe error event; conversation unchanged");

console.log("PASS Local mocked-LLM/real-MCP/development-database Phase 4.5 workflow complete");
console.log("Live OpenRouter requests: 0. Orders created: 0.");
await getPrisma().$disconnect();
process.exit(0);
