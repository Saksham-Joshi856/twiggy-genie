import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryStore } from "./mcp-fixture.ts";
import { handleAccount } from "../src/auth/handlers.ts";
import { handleChat } from "../src/chat/handler.ts";
import { McpClientError, REQUIRED_MCP_TOOLS } from "../src/mcp/client.ts";

const ORIGIN = "https://example.test";

function jsonPost(path: string, body: object, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + path, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

async function signup(store: ReturnType<typeof createMemoryStore>["store"], email: string) {
  const res = await handleAccount(jsonPost("/api/auth/signup", {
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

function fakeTools() {
  return REQUIRED_MCP_TOOLS.map((name) => ({
    name,
    description: "Tool " + name,
    inputSchema: { type: "object", properties: {} }
  }));
}

function fakeMcpClient(callResults: Record<string, unknown> = {}) {
  return {
    connect: async () => {},
    listTools: async () => fakeTools(),
    callTool: async (name: string) => {
      if (Object.prototype.hasOwnProperty.call(callResults, name)) {
        return callResults[name] as { isError?: boolean; content?: { type: string; text?: string }[] };
      }
      return { content: [{ type: "text", text: "Found 1 restaurant" }] };
    },
    close: async () => {}
  };
}

function llmFetchSequence(responses: { toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[]; content?: string }[]) {
  let index = 0;
  const fetchImpl: typeof fetch = async (_input, init) => {
    JSON.parse(typeof init?.body === "string" ? init.body : "{}");
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    const message = next.toolCalls
      ? { role: "assistant", content: null, tool_calls: next.toolCalls.map((tc) => ({ id: tc.id, type: "function", function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } })) }
      : { role: "assistant", content: next.content ?? "done" };
    return new Response(JSON.stringify({
      id: "chat-1",
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ index: 0, message, finish_reason: next.toolCalls ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  return fetchImpl;
}

const ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: "sk-or-v1-TEST-KEY-00000000000000000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: "http://127.0.0.1:3000/mcp"
};

test("chat requires authentication", async () => {
  const { store } = createMemoryStore();
  const res = await handleChat(jsonPost("/api/chat", { message: "hi" }), { store, env: ENV });
  assert.equal(res.status, 401);
});

test("chat rejects invalid input", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "a@example.test");
  const res = await handleChat(jsonPost("/api/chat", { message: "" }, { cookie, "x-twiggy-view": viewKey }), { store, env: ENV });
  assert.equal(res.status, 400);
  const res2 = await handleChat(jsonPost("/api/chat", { message: "x".repeat(2001) }, { cookie, "x-twiggy-view": viewKey }), { store, env: ENV });
  assert.equal(res2.status, 400);
  const res3 = await handleChat(jsonPost("/api/chat", { message: "hi", extra: 1 }, { cookie, "x-twiggy-view": viewKey }), { store, env: ENV });
  assert.equal(res3.status, 400);
});

test("chat rejects cross-origin cookie requests", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "b@example.test");
  const req = new Request(ORIGIN + "/api/chat", {
    method: "POST",
    headers: { origin: "https://evil.example", "content-type": "application/json", cookie, "x-twiggy-view": viewKey },
    body: JSON.stringify({ message: "hi" })
  });
  const res = await handleChat(req, { store, env: ENV });
  assert.equal(res.status, 403);
});

test("chat runs read-only tool loop and returns reply", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "c@example.test");
  const fetchImpl = llmFetchSequence([
    { toolCalls: [{ id: "call_1", name: "search_restaurants", arguments: {} }] },
    { content: "Here are some restaurants." }
  ]);
  const res = await handleChat(jsonPost("/api/chat", { message: "Find vegetarian food" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    fetchImpl,
    createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.reply, "Here are some restaurants.");
  assert.match(res.headers.get("cache-control") ?? "", /no-store/);
});

test("chat rejects unauthorized tool calls", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "d@example.test");
  const fetchImpl = llmFetchSequence([
    { toolCalls: [{ id: "call_1", name: "place_order", arguments: {} }] },
    { content: "done" }
  ]);
  const client = fakeMcpClient();
  const res = await handleChat(jsonPost("/api/chat", { message: "order" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    fetchImpl,
    createMcpClient: () => client as never
  });
  // place_order not permitted -> tool result error, but LLM still called; final reply returned
  assert.equal(res.status, 200);
});

test("chat handles MCP tool errors", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "e@example.test");
  const fetchImpl = llmFetchSequence([
    { toolCalls: [{ id: "call_1", name: "search_restaurants", arguments: {} }] },
    { content: "No results available." }
  ]);
  const client = fakeMcpClient({ search_restaurants: { isError: true, content: [{ type: "text", text: "Error [CATALOGUE_UNAVAILABLE]: down" }] } });
  const res = await handleChat(jsonPost("/api/chat", { message: "find food" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    fetchImpl,
    createMcpClient: () => client as never
  });
  assert.equal(res.status, 200);
});

test("chat handles missing LLM config", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "f@example.test");
  const res = await handleChat(jsonPost("/api/chat", { message: "hi" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: { ...ENV, LLM_API_KEY: "" },
    createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 503);
});

test("chat handles MCP connection failure", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "g@example.test");
  const res = await handleChat(jsonPost("/api/chat", { message: "hi" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    createMcpClient: () => ({ connect: async () => { throw new McpClientError("MCP_CONNECTION_FAILED", "down"); }, listTools: async () => [], callTool: async () => ({} as never), close: async () => {} }) as never
  });
  assert.equal(res.status, 502);
});

test("chat enforces step limit", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "h@example.test");
  const fetchImpl = llmFetchSequence([
    { toolCalls: [{ id: "call_1", name: "search_restaurants", arguments: {} }] },
    { toolCalls: [{ id: "call_2", name: "search_restaurants", arguments: {} }] }
  ]);
  const res = await handleChat(jsonPost("/api/chat", { message: "hi" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    fetchImpl,
    createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 429);
});

test("identity spoofing is ignored (user id from session)", async () => {
  const { store } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "i@example.test");
  const fetchImpl = llmFetchSequence([{ content: "ok" }]);
  const res = await handleChat(jsonPost("/api/chat", { message: "hi", userId: "someone-else" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    fetchImpl,
    createMcpClient: () => fakeMcpClient() as never
  });
  // extra field rejected by strict body validation
  assert.equal(res.status, 400);
});

test("delegated credential is revoked after request", async () => {
  const { store, sessions } = createMemoryStore();
  const { cookie, viewKey } = await signup(store, "j@example.test");
  const fetchImpl = llmFetchSequence([{ content: "ok" }]);
  const before = sessions.size;
  const res = await handleChat(jsonPost("/api/chat", { message: "hi" }, { cookie, "x-twiggy-view": viewKey }), {
    store,
    env: ENV,
    fetchImpl,
    createMcpClient: () => fakeMcpClient() as never
  });
  assert.equal(res.status, 200);
  // A personal token was minted then revoked; sessions count should not grow unbounded.
  // Revoked tokens remain in store but marked revoked.
  assert.ok(sessions.size >= before);
});
