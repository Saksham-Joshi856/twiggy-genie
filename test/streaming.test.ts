import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleAccount } from "../src/auth/handlers.ts";
import { digest } from "../src/auth/credentials.ts";
import { handleChat, MAX_LLM_CALLS, MAX_TOOL_STEPS, type ChatDeps } from "../src/chat/handler.ts";
import { createMemoryConversationStore, type ConversationStore, type LastSearchDish } from "../src/chat/conversations.ts";
import type { ChatEvent } from "../src/chat/events.ts";
import { createSseParser, formatSseEvent, parseChatSseMessage, readChatSse } from "../src/chat/sse.ts";
import { McpClientError } from "../src/mcp/client.ts";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import { cartForStore, createMemoryStore, ordersForStore, servicesFor } from "./mcp-fixture.ts";

const ORIGIN = "https://example.test";
const ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: "sk-or-v1-TEST-KEY-00000000000000000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: "http://127.0.0.1:3000/mcp"
};

const D0001: LastSearchDish = {
  restaurantId: "R001", restaurantName: "Dosa Corner", dishId: "D0001",
  dishName: "Masala Dosa", priceRupees: "272.00", etaMinutes: 10
};

type StreamToolCall = { id: string; name: string; argumentChunks: string[] };

type StreamRound = {
  status?: number;
  hang?: boolean;
  raw?: string;
  textChunks?: string[];
  reasoningChunks?: string[];
  toolCalls?: StreamToolCall[];
  finishReason?: string;
  networkChunkSize?: number;
};

function providerFrame(base: { id: string; model: string }, choice: Record<string, unknown>): string {
  return "data: " + JSON.stringify({ ...base, choices: [{ index: 0, ...choice }] }) + "\n\n";
}

function providerSsePayload(round: StreamRound): string {
  const base = { id: "chat-stream-1", model: "nvidia/nemotron-3.5-super-vl:free" };
  let out = "";
  for (const text of round.textChunks ?? []) {
    out += providerFrame(base, { delta: { content: text }, finish_reason: null });
  }
  for (const reasoning of round.reasoningChunks ?? []) {
    out += providerFrame(base, { delta: { reasoning }, finish_reason: null });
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
      out += providerFrame(base, { delta: { tool_calls: [toolPart] }, finish_reason: null });
    }
  }
  out += providerFrame(base, {
    delta: {},
    finish_reason: round.finishReason ?? (round.toolCalls && round.toolCalls.length > 0 ? "tool_calls" : "stop")
  });
  out += "data: [DONE]\n\n";
  return out;
}

function streamingLlmFetch(rounds: StreamRound[], capture?: unknown[]): typeof fetch {
  let index = 0;
  return async (_input, init) => {
    const requestBody = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as { stream?: boolean };
    if (capture) capture.push(requestBody);
    const round = rounds[Math.min(index, rounds.length - 1)];
    index += 1;
    if (round.status && round.status >= 400) {
      return new Response("secret raw provider error body", {
        status: round.status,
        headers: { "Content-Type": "text/plain" }
      });
    }
    if (round.hang) {
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        const fail = () => reject(new DOMException("Aborted", "AbortError"));
        if (signal?.aborted) fail();
        else signal?.addEventListener("abort", fail, { once: true });
      });
    }
    if (requestBody.stream !== true) {
      const text = round.textChunks && round.textChunks.length > 0 ? round.textChunks.join("") : null;
      const toolCalls = round.toolCalls && round.toolCalls.length > 0
        ? round.toolCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: call.argumentChunks.join("") }
          }))
        : undefined;
      const message = toolCalls
        ? { role: "assistant", content: text, tool_calls: toolCalls }
        : { role: "assistant", content: text ?? "done" };
      return Response.json({
        id: "chat-stream-1",
        model: "nvidia/nemotron-3.5-super-vl:free",
        choices: [{ index: 0, message, finish_reason: toolCalls ? "tool_calls" : "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
      });
    }
    const bytes = new TextEncoder().encode(round.raw !== undefined ? round.raw : providerSsePayload(round));
    const chunkSize = round.networkChunkSize ?? 11;
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        controller.enqueue(bytes.slice(offset, offset + chunkSize));
        offset += chunkSize;
      }
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
}

function ssePost(body: object, headers: Record<string, string> = {}) {
  return new Request(ORIGIN + "/api/chat", {
    method: "POST",
    headers: {
      origin: ORIGIN,
      "content-type": "application/json",
      accept: "text/event-stream",
      ...headers
    },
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

type CallLogEntry = { name: string; args: Record<string, unknown> };

type McpHooks = {
  onCall?: (name: string, args: Record<string, unknown>) => Promise<void> | void;
  onToken?: (token: string) => void;
  onClose?: () => void;
  failTools?: Set<string>;
};

function realMcpFactory(
  store: ReturnType<typeof createMemoryStore>["store"],
  callLog: CallLogEntry[],
  hooks: McpHooks = {}
): ChatDeps["createMcpClient"] {
  const services = servicesFor(store);
  return (options) => {
    hooks.onToken?.(options.token);
    const client = new Client({ name: "chat-streaming-test", version: "1.0.0" });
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
        if (hooks.failTools?.has(name)) {
          throw new McpClientError("MCP_CALL_FAILED", "Tool execution failed.");
        }
        await hooks.onCall?.(name, args);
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

type StreamOptions = {
  store: ReturnType<typeof createMemoryStore>["store"];
  convStore?: ConversationStore;
  auth: { cookie: string; viewKey: string; userId: string };
  message: string;
  conversationId?: string;
  rounds: StreamRound[];
  hooks?: McpHooks;
  deps?: Partial<ChatDeps>;
  capture?: unknown[];
  headers?: Record<string, string>;
};

async function openStream(options: StreamOptions) {
  const callLog: CallLogEntry[] = [];
  const capture = options.capture ?? [];
  const convStore = options.convStore ?? createMemoryConversationStore();
  const res = await handleChat(ssePost({
    message: options.message,
    ...(options.conversationId ? { conversationId: options.conversationId } : {})
  }, { cookie: options.auth.cookie, "x-twiggy-view": options.auth.viewKey, ...options.headers }), {
    store: options.store,
    conversationStore: convStore,
    env: ENV,
    fetchImpl: streamingLlmFetch(options.rounds, capture),
    createMcpClient: realMcpFactory(options.store, callLog, options.hooks),
    ...options.deps
  });
  return { res, callLog, capture, convStore };
}

async function collectSse(response: Response, signal?: AbortSignal): Promise<ChatEvent[]> {
  assert.ok(response.body);
  const events: ChatEvent[] = [];
  for await (const event of readChatSse(response.body, signal)) events.push(event);
  return events;
}

async function runStream(options: StreamOptions) {
  const opened = await openStream(options);
  const events = await collectSse(opened.res);
  return { ...opened, events };
}

async function cartOf(store: ReturnType<typeof createMemoryStore>["store"], userId: string) {
  return (await cartForStore(store)(userId, { type: "read" })).cart;
}

test("streaming: content negotiation keeps JSON default and uses SSE when requested", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "negotiate@example.test");
  const callLog: CallLogEntry[] = [];
  const deps: ChatDeps = {
    store,
    conversationStore: createMemoryConversationStore(),
    env: ENV,
    fetchImpl: streamingLlmFetch([{ textChunks: ["Hello."] }]),
    createMcpClient: realMcpFactory(store, callLog)
  };
  const jsonRequest = new Request(ORIGIN + "/api/chat", {
    method: "POST",
    headers: {
      origin: ORIGIN, "content-type": "application/json",
      accept: "application/json", cookie: auth.cookie, "x-twiggy-view": auth.viewKey
    },
    body: JSON.stringify({ message: "Hello" })
  });
  const jsonRes = await handleChat(jsonRequest, deps);
  assert.equal(jsonRes.status, 200);
  assert.match(jsonRes.headers.get("content-type") ?? "", /^application\/json/);
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.reply, "Hello.");
  assert.ok(jsonBody.events.some((event: { type: string }) => event.type === "assistant_completed"));
  assert.ok(!jsonBody.events.some((event: { type: string }) => event.type === "assistant_delta"));

  const sseRes = await handleChat(ssePost({ message: "Hello" }, { cookie: auth.cookie, "x-twiggy-view": auth.viewKey }), deps);
  assert.equal(sseRes.status, 200);
  assert.equal(sseRes.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const events = await collectSse(sseRes);
  assert.ok(events.some((event) => event.type === "assistant_delta"));
  assert.equal(events.at(-1)?.type, "done");
});

test("streaming: authentication, input validation and ownership reject before SSE headers", async () => {
  const { store } = createMemoryStore();
  const authA = await signup(store, "owner-a@example.test");
  const authB = await signup(store, "owner-b@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(authA.userId, { intent: {}, lastSearch: null });
  const drafts: ChatDeps = {
    store, conversationStore: convStore, env: ENV,
    fetchImpl: streamingLlmFetch([{ textChunks: ["ok"] }]),
    createMcpClient: realMcpFactory(store, [])
  };

  const unauthenticated = await handleChat(ssePost({ message: "Hello" }), drafts);
  assert.equal(unauthenticated.status, 401);
  assert.match(unauthenticated.headers.get("content-type") ?? "", /^application\/json/);

  const invalid = await handleChat(ssePost({ message: "" }, { cookie: authA.cookie, "x-twiggy-view": authA.viewKey }), drafts);
  assert.equal(invalid.status, 400);
  assert.match(invalid.headers.get("content-type") ?? "", /^application\/json/);

  const foreign = await handleChat(ssePost({ message: "Hello", conversationId: conversation.id }, {
    cookie: authB.cookie, "x-twiggy-view": authB.viewKey
  }), drafts);
  assert.equal(foreign.status, 404);
  assert.match(foreign.headers.get("content-type") ?? "", /^application\/json/);
  assert.equal((await foreign.json()).error.code, "CONVERSATION_NOT_FOUND");
});

test("streaming: SSE headers, framing, sequence metadata and one terminal done", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "framing@example.test");
  const opened = await openStream({
    store, auth, message: "Say hello",
    rounds: [{ textChunks: ["Hello ", "₹ world"] }]
  });
  assert.equal(opened.res.status, 200);
  assert.equal(opened.res.headers.get("content-type"), "text/event-stream; charset=utf-8");
  assert.match(opened.res.headers.get("cache-control") ?? "", /private, no-store, no-transform/);
  assert.equal(opened.res.headers.get("connection"), null);
  const raw = await opened.res.text();
  assert.match(raw, /^event: conversation_started\ndata: \{"type":"conversation_started"/);
  assert.match(raw, /\n\n/);
  const messages = createSseParser().push(raw, true);
  const events = messages.map(parseChatSseMessage);
  assert.equal(events[0].type, "conversation_started");
  assert.ok(events.every((event) => event.executionId === events[0].executionId));
  for (let i = 1; i < events.length; i += 1) {
    assert.equal(events[i].sequence, events[i - 1].sequence + 1);
  }
  const deltas = events.filter((event): event is Extract<ChatEvent, { type: "assistant_delta" }> => event.type === "assistant_delta");
  assert.equal(deltas.map((event) => event.text).join(""), "Hello ₹ world");
  assert.equal(events.filter((event) => event.type === "done").length, 1);
  assert.equal(events.filter((event) => event.type === "error").length, 0);
  assert.equal(events.at(-1)?.type, "done");
  assert.ok(events.some((event) => event.type === "assistant_completed"));
});

test("streaming: SSE consumer handles fragmented UTF-8, multiple events and comments", async () => {
  const base = { executionId: "exec-1", sequence: 1 };
  const first: ChatEvent = { ...base, type: "conversation_started", conversationId: randomUUID() };
  const second: ChatEvent = {
    ...base, sequence: 2, type: "assistant_delta", text: "Masala Dosa costs ₹272.00.\nSecond line."
  };
  const payload = ": keepalive\r\n\r\n" + formatSseEvent(first).replace(/\n/g, "\r\n") + formatSseEvent(second);
  const bytes = new TextEncoder().encode(payload);
  let cursor = 0;
  const chunked = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (cursor >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(cursor, cursor + 3));
      cursor += 3;
    }
  });
  const events: ChatEvent[] = [];
  for await (const event of readChatSse(chunked)) events.push(event);
  assert.equal(events.length, 2);
  assert.equal(events[0].type, "conversation_started");
  assert.equal(events[1].type, "assistant_delta");
  if (events[1].type === "assistant_delta") {
    assert.equal(events[1].text, "Masala Dosa costs ₹272.00.\nSecond line.");
  }
  const parser = createSseParser();
  const multiple = parser.push(": note\n\nevent: conversation_started\ndata: {\"type\":\"conversation_started\",\"conversationId\":\"x\"}\n\nevent: done\ndata: {}\n\n", true);
  assert.equal(multiple.length, 2);
  assert.equal(multiple[0].event, "conversation_started");
  assert.equal(multiple[1].event, "done");
});

test("streaming: tool_started arrives before MCP completion and fragmented tool arguments assemble once", { timeout: 8000 }, async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "timing@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const events: ChatEvent[] = [];
  let sawStartedBeforeRelease = false;
  let streamError: unknown;
  const opened = await openStream({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart.",
    hooks: {
      onCall: async (name) => {
        if (name === "add_to_cart") await gate;
      }
    },
    rounds: [
      {
        textChunks: ["I will add Masala Dosa and it is done now!"],
        toolCalls: [{
          id: "call_add_1", name: "add_to_cart",
          argumentChunks: ["{\"dishId\":\"D0001\",", "\"quantity\":1}"]
        }],
        networkChunkSize: 7
      },
      { textChunks: ["Added ", "Masala Dosa."], networkChunkSize: 5 }
    ]
  });
  try {
    for await (const event of readChatSse(opened.res.body!)) {
      events.push(event);
      if (event.type === "tool_started" && event.tool === "add_to_cart") {
        sawStartedBeforeRelease = true;
        release();
      }
    }
  } catch (err) {
    streamError = err;
  } finally {
    release();
  }
  assert.equal(streamError, undefined);
  assert.ok(sawStartedBeforeRelease, "tool_started must be delivered before the MCP call completes");
  assert.deepEqual(opened.callLog.map((entry) => entry.name), ["add_to_cart"]);
  const addStarted = events.find((event) => event.type === "tool_started" && event.tool === "add_to_cart");
  const addCompleted = events.find((event) => event.type === "tool_completed" && event.tool === "add_to_cart");
  assert.ok(addStarted && addCompleted);
  if (addStarted.type === "tool_started") assert.equal(addStarted.callId, "call_add_1");
  if (addCompleted.type === "tool_completed") assert.equal(addCompleted.callId, "call_add_1");
  assert.ok(addStarted.sequence < addCompleted.sequence);
  const cartUpdated = events.find((event) => event.type === "cart_updated");
  assert.ok(cartUpdated);
  if (cartUpdated.type === "cart_updated") {
    assert.equal(cartUpdated.cart.version, 1);
    assert.equal(cartUpdated.cart.totalRupees, "272.00");
    assert.equal(cartUpdated.cart.restaurant?.restaurantId, "R001");
    assert.equal(cartUpdated.cart.remainingRupees, "228.00");
    assert.equal(cartUpdated.cart.etaMinutes, 10);
    assert.equal(cartUpdated.cart.items[0].quantity, 1);
    assert.equal(cartUpdated.cart.problem, null);
  }
  const deltas = events.filter((event): event is Extract<ChatEvent, { type: "assistant_delta" }> => event.type === "assistant_delta");
  assert.equal(deltas.map((event) => event.text).join(""), "Added Masala Dosa.");
  assert.ok(!events.some((event) => event.type === "assistant_delta" && event.text.includes("I will add")));
  assert.equal((await cartOf(store, auth.userId)).itemCount, 1);
  assert.equal(events.at(-1)?.type, "done");
  const stored = await convStore.get(auth.userId, conversation.id);
  assert.ok(stored);
  assert.equal(stored!.messages.length, 2);
  assert.equal(stored!.messages[1].content, "Added Masala Dosa.");
});

test("streaming: failed tool emits tool_failed without fabricated completion", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "tool-fail@example.test");
  const opened = await runStream({
    store, auth, message: "Show my cart.",
    hooks: { failTools: new Set(["view_cart"]) },
    rounds: [
      { toolCalls: [{ id: "call_view", name: "view_cart", argumentChunks: ["{}"] }] },
      { textChunks: ["I could not read the saved cart."] }
    ]
  });
  const viewStarted = opened.events.find((event) => event.type === "tool_started" && event.tool === "view_cart");
  const viewFailed = opened.events.find((event) => event.type === "tool_failed" && event.tool === "view_cart");
  assert.ok(viewStarted && viewFailed);
  assert.ok(viewStarted.sequence < viewFailed.sequence);
  if (viewFailed.type === "tool_failed") {
    assert.equal(viewFailed.code, "MCP_CALL_FAILED");
    assert.equal(viewFailed.callId, "call_view");
  }
  assert.ok(!opened.events.some((event) => event.type === "tool_completed" && event.tool === "view_cart"));
  assert.ok(!opened.events.some((event) => event.type === "cart_updated"));
  assert.equal(opened.events.at(-1)?.type, "done");
});

test("streaming: blocked placement and cancellation never reach MCP", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "blocked-stream@example.test");
  const confirmationId = "ord_" + "b".repeat(43);
  const orderId = randomUUID();
  const opened = await runStream({
    store, auth, message: "Place and cancel the order now.",
    rounds: [
      {
        toolCalls: [
          { id: "call_place", name: "place_order", argumentChunks: [JSON.stringify({ confirmationId, approved: true })] },
          { id: "call_cancel", name: "cancel_order", argumentChunks: [JSON.stringify({ orderId, confirmed: true })] }
        ]
      },
      { textChunks: ["Placement and cancellation are not allowed."] }
    ]
  });
  assert.deepEqual(opened.callLog, []);
  const failures = opened.events.filter((event): event is Extract<ChatEvent, { type: "tool_failed" }> => event.type === "tool_failed");
  assert.deepEqual(failures.map((event) => event.tool).sort(), ["cancel_order", "place_order"]);
  assert.ok(failures.every((event) => event.code === "TOOL_NOT_PERMITTED"));
  assert.ok(!opened.events.some((event) => event.type === "tool_started"));
  const serialized = JSON.stringify(opened.events);
  assert.ok(!serialized.includes(confirmationId));
  assert.ok(!serialized.includes(orderId));
  assert.equal(opened.events.at(-1)?.type, "done");
});

test("streaming: duplicate model add calls mutate the cart once", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "duplicate-stream@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const opened = await runStream({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart.",
    rounds: [
      {
        toolCalls: [
          { id: "call_add_1", name: "add_to_cart", argumentChunks: ["{\"dishId\":\"D0001\",\"quantity\":1}"] },
          { id: "call_add_2", name: "add_to_cart", argumentChunks: ["{\"dishId\":\"D0001\",\"quantity\":1}"] }
        ]
      },
      { textChunks: ["Added one Masala Dosa."] }
    ]
  });
  assert.equal(opened.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 1);
  const duplicate = opened.events.find((event) =>
    event.type === "tool_failed" && event.tool === "add_to_cart" && event.code === "DUPLICATE_MUTATION");
  assert.ok(duplicate);
  assert.equal(opened.events.filter((event) => event.type === "cart_updated").length, 1);
  assert.equal(opened.events.at(-1)?.type, "done");
});

test("streaming: preview_ready only for valid previews and no private confirmation data leaks", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "preview-stream@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const add = await runStream({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart.",
    rounds: [
      { toolCalls: [{ id: "call_add", name: "add_to_cart", argumentChunks: ["{\"dishId\":\"D0001\",\"quantity\":1}"] }] },
      { textChunks: ["Added."] }
    ]
  });
  assert.equal(add.events.at(-1)?.type, "done");

  const preview = await runStream({
    store, convStore, auth, conversationId: conversation.id,
    message: "Preview my order for checkout.",
    rounds: [
      { toolCalls: [{ id: "call_preview", name: "preview_order", argumentChunks: ["{}"] }] },
      { textChunks: ["Version 1 is ready."] }
    ]
  });
  const ready = preview.events.find((event) => event.type === "preview_ready");
  assert.ok(ready);
  if (ready.type === "preview_ready") {
    assert.equal(ready.preview.readyForApproval, true);
    assert.equal(ready.preview.totalRupees, "272.00");
  }
  const serialized = JSON.stringify(preview.events);
  assert.doesNotMatch(serialized, /ord_/);
  assert.doesNotMatch(serialized, /confirmationId/i);
  assert.doesNotMatch(serialized, /deliveryAddress/i);
  assert.doesNotMatch(serialized, /Bengaluru Gate 1/);
  assert.equal(ordersForStore(store).length, 0);
  assert.equal(preview.events.at(-1)?.type, "done");

  const mismatch = await runStream({
    store, convStore, auth, conversationId: conversation.id,
    message: "Preview my order for checkout under 200 rupees.",
    rounds: [
      { toolCalls: [{ id: "call_preview_2", name: "preview_order", argumentChunks: ["{}"] }] },
      { textChunks: ["Preview is ready."] }
    ]
  });
  assert.ok(!mismatch.events.some((event) => event.type === "preview_ready"));
  const failed = mismatch.events.find((event) => event.type === "tool_failed" && event.tool === "preview_order");
  assert.ok(failed);
  if (failed.type === "tool_failed") assert.equal(failed.code, "OVER_BUDGET");
  assert.equal(ordersForStore(store).length, 0);
  assert.equal(mismatch.events.at(-1)?.type, "done");
});

test("streaming: empty final response falls back with tool-call-only null content and hides reasoning", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "empty-stream@example.test");
  const opened = await runStream({
    store, auth, message: "Show my cart.",
    rounds: [
      { toolCalls: [{ id: "call_view", name: "view_cart", argumentChunks: ["{}"] }] },
      { textChunks: [], reasoningChunks: ["HIDDEN_REASONING_MARKER: the cart is empty"], finishReason: "stop" }
    ]
  });
  assert.ok(!opened.events.some((event) => event.type === "error"));
  const done = opened.events.at(-1);
  assert.equal(done?.type, "done");
  if (done?.type === "done") {
    assert.match(done.result.reply, /saved cart is empty/i);
  }
  const deltas = opened.events.filter((event): event is Extract<ChatEvent, { type: "assistant_delta" }> => event.type === "assistant_delta");
  assert.ok(deltas.length > 0);
  assert.ok(!JSON.stringify(opened.events).includes("HIDDEN_REASONING_MARKER"));
});

test("streaming: provider rate limit returns safe SSE error without raw provider body", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "rate-limit-stream@example.test");
  const opened = await runStream({
    store, auth, message: "Hello",
    rounds: [{ status: 429 }]
  });
  const errorEvent = opened.events.find((event) => event.type === "error");
  assert.ok(errorEvent);
  if (errorEvent.type === "error") assert.equal(errorEvent.code, "LLM_RATE_LIMITED");
  assert.ok(!opened.events.some((event) => event.type === "done"));
  assert.ok(!JSON.stringify(opened.events).includes("secret raw provider error body"));
});

test("streaming: provider timeout returns LLM_TIMEOUT and no done event", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "timeout-stream@example.test");
  let nowCalls = 0;
  const opened = await runStream({
    store, auth, message: "Hello",
    rounds: [{ hang: true }],
    deps: { now: () => { nowCalls += 1; return nowCalls === 1 ? 0 : 54_999; } }
  });
  const errorEvent = opened.events.find((event) => event.type === "error");
  assert.ok(errorEvent);
  if (errorEvent.type === "error") assert.equal(errorEvent.code, "LLM_TIMEOUT");
  assert.ok(!opened.events.some((event) => event.type === "done"));
});

test("streaming: request deadline returns CHAT_DEADLINE_EXCEEDED before provider call", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "deadline-stream@example.test");
  const capture: unknown[] = [];
  let nowCalls = 0;
  const opened = await runStream({
    store, auth, message: "Hello", capture,
    rounds: [{ textChunks: ["never"] }],
    deps: { now: () => { nowCalls += 1; return nowCalls === 1 ? 0 : 60_000; } }
  });
  assert.equal(capture.length, 0);
  const errorEvent = opened.events.find((event) => event.type === "error");
  assert.ok(errorEvent);
  if (errorEvent.type === "error") assert.equal(errorEvent.code, "CHAT_DEADLINE_EXCEEDED");
  assert.ok(!opened.events.some((event) => event.type === "done"));
});

test("streaming: malformed tool arguments and empty provider streams fail safely", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "malformed-stream@example.test");
  const badArgs = await runStream({
    store, auth, message: "Find food.",
    rounds: [
      { toolCalls: [{ id: "call_bad", name: "search_restaurants", argumentChunks: ["{\"city\":", "not-json"] }] }
    ]
  });
  assert.deepEqual(badArgs.callLog, []);
  const badError = badArgs.events.find((event) => event.type === "error");
  assert.ok(badError);
  if (badError.type === "error") assert.equal(badError.code, "LLM_MALFORMED_RESPONSE");
  assert.ok(!badArgs.events.some((event) => event.type === "done"));

  const emptyStream = await runStream({
    store, auth, message: "Hello",
    rounds: [{ raw: "" }]
  });
  const emptyError = emptyStream.events.find((event) => event.type === "error");
  assert.ok(emptyError);
  if (emptyError.type === "error") assert.equal(emptyError.code, "LLM_MALFORMED_RESPONSE");
});

test("streaming: step and LLM request limits are preserved", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "limits-stream@example.test");
  const opened = await runStream({
    store, auth, message: "Search many times.",
    rounds: [
      { toolCalls: [
        { id: "c1", name: "search_restaurants", argumentChunks: ["{}"] },
        { id: "c2", name: "search_restaurants", argumentChunks: ["{}"] },
        { id: "c3", name: "search_restaurants", argumentChunks: ["{}"] }
      ] },
      { toolCalls: [
        { id: "c4", name: "search_restaurants", argumentChunks: ["{}"] },
        { id: "c5", name: "search_restaurants", argumentChunks: ["{}"] },
        { id: "c6", name: "search_restaurants", argumentChunks: ["{}"] }
      ] },
      { toolCalls: [{ id: "c7", name: "search_restaurants", argumentChunks: ["{}"] }] },
      { toolCalls: [{ id: "c8", name: "search_restaurants", argumentChunks: ["{}"] }] }
    ]
  });
  assert.equal(opened.capture.length, MAX_LLM_CALLS);
  assert.ok(opened.callLog.length <= MAX_TOOL_STEPS);
  const errorEvent = opened.events.find((event) => event.type === "error");
  assert.ok(errorEvent);
  if (errorEvent.type === "error") assert.equal(errorEvent.code, "CHAT_STEP_LIMIT");
  assert.ok(!opened.events.some((event) => event.type === "done"));
});

test("streaming: normal completion closes MCP and revokes the delegated credential", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "cleanup-stream@example.test");
  const tokens: string[] = [];
  let closes = 0;
  const opened = await runStream({
    store, auth, message: "Hello",
    hooks: { onToken: (token) => tokens.push(token), onClose: () => { closes += 1; } },
    rounds: [{ textChunks: ["Hello."] }]
  });
  assert.equal(opened.events.at(-1)?.type, "done");
  assert.equal(tokens.length, 1);
  assert.equal(closes, 1);
  assert.equal(await store.resolve(digest(tokens[0]), "PERSONAL"), null);
});

test("streaming: conversation update conflict after mutation emits error without repeating add", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "conflict-stream@example.test");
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
  const opened = await runStream({
    store, convStore: wrapped, auth, conversationId: seeded.id,
    message: "Add one Masala Dosa to my cart.",
    rounds: [
      { toolCalls: [{ id: "call_add", name: "add_to_cart", argumentChunks: ["{\"dishId\":\"D0001\",\"quantity\":1}"] }] },
      { textChunks: ["Added."] }
    ]
  });
  assert.equal(opened.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 1);
  assert.ok(opened.events.some((event) => event.type === "cart_updated"));
  const errorEvent = opened.events.find((event) => event.type === "error");
  assert.ok(errorEvent);
  if (errorEvent.type === "error") assert.equal(errorEvent.code, "CONFLICT");
  assert.ok(!opened.events.some((event) => event.type === "done"));
});

test("streaming: client disconnection after cart mutation preserves cart and reconciles without retry", { timeout: 8000 }, async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "disconnect-stream@example.test");
  const convStore = createMemoryConversationStore();
  const conversation = await convStore.create(auth.userId, { intent: {}, lastSearch: [D0001] });
  const tokens: string[] = [];
  let closeResolve!: () => void;
  const closed = new Promise<void>((resolve) => { closeResolve = resolve; });
  const opened = await openStream({
    store, convStore, auth, conversationId: conversation.id,
    message: "Add one Masala Dosa to my cart.",
    hooks: {
      onToken: (token) => tokens.push(token),
      onClose: () => closeResolve()
    },
    rounds: [
      { toolCalls: [{ id: "call_add", name: "add_to_cart", argumentChunks: ["{\"dishId\":\"D0001\",\"quantity\":1}"] }] },
      { hang: true }
    ]
  });
  assert.equal(opened.res.status, 200);
  const controller = new AbortController();
  const events: ChatEvent[] = [];
  let aborted = false;
  try {
    for await (const event of readChatSse(opened.res.body!, controller.signal)) {
      events.push(event);
      if (event.type === "cart_updated") {
        aborted = true;
        controller.abort();
      }
    }
  } catch (err) {
    assert.equal((err as DOMException).name, "AbortError");
  }
  assert.ok(aborted);
  await Promise.race([
    closed,
    new Promise((_resolve, reject) => setTimeout(() => reject(new Error("stream cleanup timed out")), 4000))
  ]);
  assert.ok(!events.some((event) => event.type === "done"));
  assert.equal(opened.callLog.filter((entry) => entry.name === "add_to_cart").length, 1);
  assert.equal((await cartOf(store, auth.userId)).itemCount, 1);
  const stored = await convStore.get(auth.userId, conversation.id);
  assert.ok(stored);
  assert.ok(stored!.messages.some((message) => message.role === "user" && message.content.includes("Add one Masala Dosa")));
  assert.ok(stored!.messages.some((message) => message.role === "assistant" && /Cart version 1|interrupted/i.test(message.content)));
  assert.equal(tokens.length, 1);
  assert.equal(await store.resolve(digest(tokens[0]), "PERSONAL"), null);
});

test("streaming: search tool completion carries bounded recommendation cards without private data", async () => {
  const { store } = createMemoryStore();
  const auth = await signup(store, "cards-stream@example.test");
  const opened = await runStream({
    store, auth, message: "Find a dosa.",
    rounds: [
      { toolCalls: [{ id: "call_search", name: "search_restaurants", argumentChunks: ["{}"] }] },
      { textChunks: ["Found a dosa for you."] }
    ]
  });
  const completed = opened.events.find((event) => event.type === "tool_completed" && event.tool === "search_restaurants");
  assert.ok(completed);
  if (completed.type === "tool_completed") {
    assert.equal(completed.callId, "call_search");
    assert.ok(Array.isArray(completed.recommendations));
    assert.ok(completed.recommendations!.length > 0);
    const card = completed.recommendations![0];
    assert.equal(card.dishId, "D0022");
    assert.equal(card.name, "Cold Coffee");
    assert.equal(card.restaurantId, "R005");
    assert.equal(card.restaurantName, "Cafe Two");
    assert.equal(card.priceRupees, "120.00");
    assert.equal(card.kind, "veg");
    assert.equal(card.spiceLevel, 0);
    assert.equal(card.etaMinutes, 4);
    assert.deepEqual(card.declaredAllergens, ["dairy"]);
  }
  const done = opened.events.at(-1);
  assert.equal(done?.type, "done");
  if (done?.type === "done") assert.ok(!JSON.stringify(done.result.toolResults).includes("recommendations"));
  assert.ok(!JSON.stringify(opened.events).includes("confirmationId"));
  assert.ok(!JSON.stringify(opened.events).includes("approvalReference"));
});
