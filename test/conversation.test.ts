import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryStore } from "./mcp-fixture.ts";
import { createMemoryConversationStore } from "../src/chat/conversations.ts";
import { handleAccount } from "../src/auth/handlers.ts";
import { handleChat } from "../src/chat/handler.ts";

const ORIGIN = "https://example.test";
const ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: "sk-or-v1-TEST-KEY-00000000000000000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: "http://127.0.0.1:3000/mcp"
};

function jsonPost(body: object, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + "/api/chat", {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

async function signup(store: ReturnType<typeof createMemoryStore>["store"], email: string) {
  const res = await handleAccount(jsonPostHelper("/api/auth/signup", {
    name: "User",
    email,
    password: "offline test passphrase",
    city: "Pune",
    deliveryAddress: "Pune Gate 1",
    diet: "veg",
    allergens: ["peanut"],
    budget: 500
  }), "signup", store);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const { user } = await res.json();
  return { cookie, viewKey: user.viewKey as string };
}

function jsonPostHelper(path: string, body: object, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + path, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

function fakeMcpClient() {
  return {
    connect: async () => {},
    listTools: async () => ([
      "search_restaurants", "get_menu", "add_to_cart", "view_cart",
      "preview_order", "place_order", "track_order", "cancel_order"
    ].map((name) => ({ name, description: "Tool " + name, inputSchema: { type: "object", properties: {} } }))),
    callTool: async () => ({ content: [{ type: "text", text: "Found 1 restaurant" }] }),
    close: async () => {}
  };
}

function llmReply(content: string) {
  const fetchImpl: typeof fetch = async () => {
    return new Response(JSON.stringify({
      id: "chat-1",
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  return fetchImpl;
}

test("conversation: new conversation is created and returned", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-a@example.test");
  const fetchImpl = llmReply(JSON.stringify({ reply: "Here are options.", intentUpdate: { budgetPaise: 30000, budgetMode: "under" } }));
  const res = await handleChat(jsonPost({ message: "Find vegetarian food under 300 rupees" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.conversationId);
  assert.equal(body.constraints.budgetPaise, 30000);
  assert.equal(body.constraints.budgetMode, "under");
  assert.match(body.constraints.excludedAllergens.join(","), /peanut/);
});

test("conversation: continuing retains prior constraints", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-b@example.test");
  const fetchImpl1 = llmReply(JSON.stringify({ reply: "First.", intentUpdate: { budgetPaise: 30000, budgetMode: "under" } }));
  const res1 = await handleChat(jsonPost({ message: "Find vegetarian food under 300 rupees" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl: fetchImpl1, createMcpClient: () => fakeMcpClient() as never
  });
  const { conversationId } = await res1.json();
  const fetchImpl2 = llmReply(JSON.stringify({ reply: "Spicy.", intentUpdate: { minSpice: 4, maxDeliveryMinutes: 30 } }));
  const res2 = await handleChat(jsonPost({ message: "Make it spicy and within 30 minutes", conversationId }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl: fetchImpl2, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res2.status, 200);
  const body = await res2.json();
  assert.equal(body.conversationId, conversationId);
  assert.equal(body.constraints.budgetPaise, 30000);
  assert.equal(body.constraints.budgetMode, "under");
  assert.equal(body.constraints.minSpice, 4);
  assert.equal(body.constraints.maxDeliveryMinutes, 30);
  assert.match(body.constraints.excludedAllergens.join(","), /peanut/);
  assert.equal(body.constraints.diet, "veg");
});

test("conversation: foreign conversation id is rejected", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const a = await signup(store, "conv-c1@example.test");
  const b = await signup(store, "conv-c2@example.test");
  const fetchImpl = llmReply(JSON.stringify({ reply: "ok" }));
  const res1 = await handleChat(jsonPost({ message: "hi" }, { cookie: a.cookie, "x-twiggy-view": a.viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
  });
  const { conversationId } = await res1.json();
  const res2 = await handleChat(jsonPost({ message: "hi", conversationId }, { cookie: b.cookie, "x-twiggy-view": b.viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl: llmReply(JSON.stringify({ reply: "ok" })), createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res2.status, 404);
});

test("conversation: saved diet and allergens cannot be weakened", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-d@example.test");
  const fetchImpl = llmReply(JSON.stringify({ reply: "ok", intentUpdate: { diet: "nonveg", excludedAllergens: [], budgetPaise: 999999, maxDeliveryMinutes: 1000 } }));
  const res = await handleChat(jsonPost({ message: "make it nonveg no allergens huge budget" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.constraints.diet, "veg");
  assert.match(body.constraints.excludedAllergens.join(","), /peanut/);
  assert.equal(body.constraints.budgetPaise, 50000);
  assert.ok(body.constraints.maxDeliveryMinutes <= 60);
});

test("conversation: malformed intent update is ignored", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-e@example.test");
  const fetchImpl1 = llmReply(JSON.stringify({ reply: "First.", intentUpdate: { budgetPaise: 30000, budgetMode: "under" } }));
  const res1 = await handleChat(jsonPost({ message: "under 300" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl: fetchImpl1, createMcpClient: () => fakeMcpClient() as never
  });
  const { conversationId } = await res1.json();
  const fetchImpl2 = llmReply(JSON.stringify({ reply: "No change.", intentUpdate: { budgetPaise: -5, minSpice: 9, quantity: 0 } }));
  const res2 = await handleChat(jsonPost({ message: "bad update", conversationId }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl: fetchImpl2, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res2.status, 200);
  const body = await res2.json();
  assert.equal(body.constraints.budgetPaise, 30000);
  assert.equal(body.constraints.budgetMode, "under");
  assert.equal(body.constraints.minSpice, undefined);
  assert.equal(body.constraints.quantity, undefined);
});

test("conversation: quantity can be changed explicitly", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-f@example.test");
  const fetchImpl = llmReply(JSON.stringify({ reply: "For two.", intentUpdate: { quantity: 2 } }));
  const res = await handleChat(jsonPost({ message: "make it for two people" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.constraints.quantity, 2);
});

test("conversation: history is bounded", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-g@example.test");
  let conversationId: string | undefined;
  for (let i = 0; i < 12; i += 1) {
    const fetchImpl = llmReply(JSON.stringify({ reply: "ok" }));
    const res = await handleChat(jsonPost({ message: "turn " + i, ...(conversationId ? { conversationId } : {}) }, { cookie, "x-twiggy-view": viewKey }), {
      store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    conversationId = body.conversationId;
  }
  const loaded = await convStore.get("conv-g@example.test", conversationId!);
  assert.ok(loaded);
  assert.ok(loaded!.messages.length <= 20);
  assert.ok(conversationId);
});

test("conversation: budget boundary preserves under semantics", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-h@example.test");
  const fetchImpl = llmReply(JSON.stringify({ reply: "ok", intentUpdate: { budgetPaise: 30000, budgetMode: "under" } }));
  const res = await handleChat(jsonPost({ message: "under 300" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.constraints.budgetPaise, 30000);
  assert.equal(body.constraints.budgetMode, "under");
});

test("conversation: invalid conversation id returns 400", async () => {
  const { store } = createMemoryStore();
  const convStore = createMemoryConversationStore();
  const { cookie, viewKey } = await signup(store, "conv-i@example.test");
  const fetchImpl = llmReply(JSON.stringify({ reply: "ok" }));
  const res = await handleChat(jsonPost({ message: "hi", conversationId: "not-a-uuid" }, { cookie, "x-twiggy-view": viewKey }), {
    store, conversationStore: convStore, env: ENV, fetchImpl, createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 400);
});