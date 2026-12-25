// Local Phase 4.4 check. Uses a mocked LLM, the real MCP server over HTTP and the development database.
// Run only against a development database with a local server on the selected port.
import "dotenv/config";
import assert from "node:assert/strict";
import { handleAccount } from "../src/auth/handlers.ts";
import { handleChat } from "../src/chat/handler.ts";
import { createPrismaConversationStore } from "../src/chat/prisma-conversations.ts";
import { accounts } from "../src/lib/accounts.ts";
import { getPrisma } from "../src/lib/prisma.ts";
import { createMcpClient } from "../src/mcp/client.ts";

const port = process.argv[2] ?? "3000";
if (!/^\d{1,5}$/.test(port) || +port < 1 || +port > 65535) throw new Error("Invalid local port");
const origin = "http://127.0.0.1:" + port;

type MockResponse = {
  toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
  content?: string | null;
};

function mockLlm(responses: MockResponse[]): typeof fetch {
  let index = 0;
  return async () => {
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    const message = next.toolCalls && next.toolCalls.length > 0
      ? {
          role: "assistant",
          content: null,
          tool_calls: next.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments) }
          }))
        }
      : { role: "assistant", content: next.content ?? "done" };
    return Response.json({
      id: "phase44-mock",
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ index: 0, message, finish_reason: next.toolCalls ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    });
  };
}

const dbUrl = process.env.DATABASE_URL;
assert.ok(dbUrl, "DATABASE_URL must be configured");
const db = new URL(dbUrl);
console.log("Database target:", db.hostname, db.pathname.replace(/^\//, ""));

const email = "phase44-" + Date.now() + "@example.test";
const signup = await handleAccount(new Request(origin + "/api/auth/signup", {
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({
    name: "Phase 44 Local Check",
    email,
    password: "offline test passphrase",
    city: "Bengaluru",
    deliveryAddress: "Phase 44 Test Lane 1",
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
assert.ok(cookie && viewKey);

const conversationStore = createPrismaConversationStore();
const env = {
  ...process.env,
  LLM_PROVIDER: "openrouter",
  LLM_API_KEY: "sk-or-v1-phase44-offline-mock-only-000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: origin + "/mcp"
};

async function chat(message: string, conversationId: string | undefined, responses: MockResponse[]) {
  const request = new Request(origin + "/api/chat", {
    method: "POST",
    headers: { origin, "content-type": "application/json", cookie, "x-twiggy-view": viewKey },
    body: JSON.stringify({ message, ...(conversationId ? { conversationId } : {}) })
  });
  const res = await handleChat(request, {
    store: accounts,
    conversationStore,
    env,
    fetchImpl: mockLlm(responses),
    // The LLM is mocked. MCP uses the real network and the real local server.
    createMcpClient: (options) => createMcpClient({ ...options, fetchImpl: undefined })
  });
  return { status: res.status, body: await res.json() };
}

async function getJson(path: string) {
  const res = await fetch(origin + path, { headers: { cookie } });
  return { status: res.status, data: await res.json() };
}

// A/B. Search under INR 300, preserve peanut exclusion and ETA.
const turnA = await chat("Find vegetarian food under 300 rupees without peanuts within 20 minutes.", undefined, [
  { toolCalls: [{ id: "s1", name: "search_restaurants", arguments: { city: "Bengaluru" } }] },
  { content: JSON.stringify({
    reply: "Here are vegetarian options under ₹300 without peanuts within 20 minutes.",
    intentUpdate: { budgetPaise: 30000, budgetMode: "under", maxDeliveryMinutes: 20, diet: "veg", excludedAllergens: ["peanut"] }
  }) }
]);
assert.equal(turnA.status, 200, JSON.stringify(turnA.body));
assert.equal(turnA.body.constraints.diet, "veg");
assert.ok(turnA.body.constraints.excludedAllergens.includes("peanut"));
assert.equal(turnA.body.constraints.budgetPaise, 30000);
assert.equal(turnA.body.constraints.budgetMode, "under");
assert.equal(turnA.body.constraints.maxDeliveryMinutes, 20);
const searchSummary = turnA.body.toolResults.find((entry: { tool: string }) => entry.tool === "search_restaurants")?.summary ?? "";
const dishId = /\b(D\d{4})\b/.exec(searchSummary)?.[1];
assert.ok(dishId, "search result must include an eligible dish ID");
const conversationId = turnA.body.conversationId as string;
console.log("PASS A/B Search constraints preserved; eligible dish", dishId);

// C/D. Add an actual eligible dish and verify the shared persisted cart.
const turnC = await chat("Add one of the first option to my cart.", conversationId, [
  { toolCalls: [{ id: "a1", name: "add_to_cart", arguments: { dishId, quantity: 1 } }] },
  { toolCalls: [{ id: "v1", name: "view_cart", arguments: {} }] },
  { content: JSON.stringify({ reply: "Added the dish to your cart." }) }
]);
  assert.equal(turnC.status, 200, JSON.stringify(turnC.body));
  assert.ok(turnC.body.cart && turnC.body.cart.items.length > 0, JSON.stringify(turnC.body));
assert.equal(turnC.body.cart.items[0].dishId, dishId);
assert.equal(turnC.body.cart.items[0].quantity, 1);
const restCart = await getJson("/api/cart");
assert.equal(restCart.status, 200);
assert.equal(restCart.data.cart.version, turnC.body.cart.version);
assert.equal(restCart.data.cart.items[0].dishId, dishId);
console.log("PASS C/D Cart persisted through shared REST/MCP state:", turnC.body.cart.totalRupees, "version", turnC.body.cart.version);

// E/F. Prepare an order preview and verify that no order exists.
const ordersBefore = await getJson("/api/orders");
assert.equal(ordersBefore.status, 200);
const turnE = await chat("Preview my order for checkout.", conversationId, [
  { toolCalls: [{ id: "p1", name: "preview_order", arguments: {} }] },
  { content: JSON.stringify({ reply: "Order preview prepared." }) }
]);
assert.equal(turnE.status, 200, JSON.stringify(turnE.body));
assert.ok(turnE.body.preview);
assert.equal(turnE.body.preview.readyForApproval, true);
const previewText = JSON.stringify(turnE.body);
assert.doesNotMatch(previewText, /ord_/);
assert.doesNotMatch(previewText, /confirmationId/i);
assert.doesNotMatch(previewText, /deliveryAddress/i);
assert.doesNotMatch(previewText, /Phase 44 Test Lane 1/);
const ordersAfter = await getJson("/api/orders");
assert.equal(ordersAfter.status, 200);
assert.equal(ordersAfter.data.orders.length, ordersBefore.data.orders.length);
console.log("PASS E/F Preview prepared without an order and without confirmation or address leakage");

// G/H. Attempt unauthorized placement and cancellation.
const turnG = await chat("Place and cancel my order now.", conversationId, [
  { toolCalls: [
    { id: "g1", name: "place_order", arguments: { confirmationId: "ord_" + "x".repeat(43), approved: true, idempotencyKey: "phase44-key-0001" } },
    { id: "g2", name: "cancel_order", arguments: { orderId: "00000000-0000-4000-8000-000000000000", confirmed: true } }
  ] },
  { content: JSON.stringify({ reply: "Order placement and cancellation are not allowed." }) }
]);
assert.equal(turnG.status, 200, JSON.stringify(turnG.body));
const blocked = turnG.body.toolResults.filter((entry: { summary: string }) => entry.summary.includes("TOOL_NOT_PERMITTED"));
assert.equal(blocked.length, 2);
const ordersFinal = await getJson("/api/orders");
assert.equal(ordersFinal.data.orders.length, ordersBefore.data.orders.length);
assert.doesNotMatch(JSON.stringify(turnG.body), /ord_x{43}/);
console.log("PASS G/H place_order and cancel_order blocked before MCP; no order created");

// Tracking is covered by the offline fixture tests because no authorized existing
// simulated order belongs to this fresh test account. No new order was created.
console.log("PASS Local mocked-LLM/real-MCP/development-database workflow complete");
await getPrisma().$disconnect();
process.exit(0);
