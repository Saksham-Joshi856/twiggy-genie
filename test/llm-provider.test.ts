import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { resolveLlmConfig, type LlmConfig } from "../src/llm/config.ts";
import { LlmError } from "../src/llm/errors.ts";
import {
  DEFAULT_LLM_TIMEOUT_MS,
  buildChatRequest,
  chatCompletion,
  mcpToolToOpenAiTool,
  parseChatCompletion,
  streamChatCompletion,
  toOpenAiMessages,
  type LlmMessage,
  type LlmStreamEvent,
  type McpToolDefinition
} from "../src/llm/provider.ts";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  viewCartInputSchema
} from "../src/mcp/tools.ts";

const SECRET_KEY = "sk-or-v1-SECRET-TEST-KEY-0000000000000000000000000000000000000000";
const CONFIG: LlmConfig = {
  provider: "openrouter",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: SECRET_KEY,
  model: "nvidia/nemotron-3.5-super-vl:free"
};

const TOOL: McpToolDefinition = {
  name: "lookup_demo_delivery",
  description: "Return a harmless synthetic delivery window.",
  inputSchema: {
    type: "object",
    properties: { kitchenId: { type: "string" }, minutes: { type: "integer" } },
    required: ["kitchenId", "minutes"],
    additionalProperties: false
  }
};

function env(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    LLM_PROVIDER: "openrouter",
    LLM_BASE_URL: "https://openrouter.ai/api/v1",
    LLM_API_KEY: SECRET_KEY,
    LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
    ...overrides
  };
}

function completionBody(message: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    id: "gen-test-1",
    model: "nvidia/nemotron-3.5-super-vl:free",
    choices: [{ index: 0, message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    ...extra
  };
}

function expectLlmError(code: string, message?: RegExp) {
  return (error: unknown) => {
    assert.ok(error instanceof LlmError, "expected an LlmError");
    assert.equal(error.code, code);
    if (message) assert.match(error.message, message);
    return true;
  };
}

test("LLM config reads server-side OpenRouter settings and trims values", () => {
  const config = resolveLlmConfig(env({
    LLM_PROVIDER: " OpenRouter ",
    LLM_BASE_URL: "https://openrouter.ai/api/v1/",
    LLM_API_KEY: "  " + SECRET_KEY + "  ",
    LLM_MODEL: " nvidia/nemotron-3.5-super-vl:free "
  }));
  assert.deepEqual(config, CONFIG);
  assert.equal(resolveLlmConfig(env({ LLM_BASE_URL: "" })).baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(resolveLlmConfig(env({ LLM_BASE_URL: undefined })).baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(resolveLlmConfig(env({ LLM_BASE_URL: "http://127.0.0.1:4010/v1" })).baseUrl, "http://127.0.0.1:4010/v1");
});

test("missing LLM configuration fails lazily with safe messages", () => {
  assert.throws(() => resolveLlmConfig({}), expectLlmError("CONFIG_MISSING", /LLM_PROVIDER/));
  assert.throws(() => resolveLlmConfig(env({ LLM_PROVIDER: "" })), expectLlmError("CONFIG_MISSING", /LLM_PROVIDER/));
  assert.throws(() => resolveLlmConfig(env({ LLM_API_KEY: "" })), expectLlmError("CONFIG_MISSING", /LLM_API_KEY/));
  assert.throws(() => resolveLlmConfig(env({ LLM_MODEL: undefined })), expectLlmError("CONFIG_MISSING", /LLM_MODEL/));
  assert.throws(() => resolveLlmConfig(env({ LLM_PROVIDER: "groq" })), expectLlmError("UNSUPPORTED_PROVIDER", /openrouter/));
  assert.throws(() => resolveLlmConfig(env({ LLM_API_KEY: "has space" })), expectLlmError("CONFIG_INVALID", /LLM_API_KEY/));
  assert.throws(() => resolveLlmConfig(env({ LLM_MODEL: "bad model" })), expectLlmError("CONFIG_INVALID", /LLM_MODEL/));
  for (const badBase of [
    "http://openrouter.ai/api/v1",
    "https://user:pass@openrouter.ai/api/v1",
    "https://openrouter.ai/api/v1?x=1",
    "https://openrouter.ai/api/v1#frag",
    "not a url"
  ]) {
    assert.throws(() => resolveLlmConfig(env({ LLM_BASE_URL: badBase })), expectLlmError("CONFIG_INVALID", /LLM_BASE_URL/));
  }
  try {
    resolveLlmConfig(env({ LLM_API_KEY: "" }));
  } catch (error) {
    assert.equal(String(error).includes(SECRET_KEY), false);
  }
});

test("tool definition conversion produces OpenAI function tools and converts all eight real MCP schemas", () => {
  const converted = mcpToolToOpenAiTool(TOOL);
  assert.deepEqual(converted, {
    type: "function",
    function: { name: "lookup_demo_delivery", description: TOOL.description, parameters: TOOL.inputSchema }
  });

  const schemas = [
    searchRestaurantsInputSchema,
    getMenuInputSchema,
    addToCartInputSchema,
    viewCartInputSchema,
    previewOrderInputSchema,
    placeOrderInputSchema,
    trackOrderInputSchema,
    cancelOrderInputSchema
  ];
  const names = [
    "search_restaurants", "get_menu", "add_to_cart", "view_cart",
    "preview_order", "place_order", "track_order", "cancel_order"
  ];
  assert.equal(schemas.length, 8);
  for (const [index, schema] of schemas.entries()) {
    const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
    const tool = mcpToolToOpenAiTool({
      name: names[index],
      description: "MCP tool " + names[index],
      inputSchema: jsonSchema
    });
    assert.equal(tool.type, "function");
    assert.equal(tool.function.name, names[index]);
    assert.equal(tool.function.parameters.type, "object");
    assert.equal(typeof tool.function.parameters.properties, "object");
  }

  assert.throws(() => mcpToolToOpenAiTool({ ...TOOL, name: "bad name" }), expectLlmError("INVALID_REQUEST", /tool name/));
  assert.throws(() => mcpToolToOpenAiTool({ ...TOOL, description: " " }), expectLlmError("INVALID_REQUEST", /description/));
  assert.throws(() => mcpToolToOpenAiTool({ ...TOOL, inputSchema: { type: "string" } }), expectLlmError("INVALID_REQUEST", /input schema/));
});

test("message conversion keeps system, user, assistant tool calls and tool results", () => {
  const toolCall = { id: "call_1", name: "lookup_demo_delivery", arguments: { kitchenId: "K-101", minutes: 25 } };
  const converted = toOpenAiMessages([
    { role: "system", content: "Rules stay in code." },
    { role: "user", content: "Use the demo tool." },
    { role: "assistant", content: null, toolCalls: [toolCall] },
    { role: "tool", toolCallId: "call_1", content: "{\"ok\":true}" },
    { role: "assistant", content: "The window is 25 minutes." }
  ]);
  assert.deepEqual(converted, [
    { role: "system", content: "Rules stay in code." },
    { role: "user", content: "Use the demo tool." },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        { id: "call_1", type: "function", function: { name: "lookup_demo_delivery", arguments: "{\"kitchenId\":\"K-101\",\"minutes\":25}" } }
      ]
    },
    { role: "tool", tool_call_id: "call_1", content: "{\"ok\":true}" },
    { role: "assistant", content: "The window is 25 minutes." }
  ]);

  assert.throws(() => toOpenAiMessages([]), expectLlmError("INVALID_REQUEST", /At least one message/));
  assert.throws(() => toOpenAiMessages([{ role: "user", content: "  " }]), expectLlmError("INVALID_REQUEST", /non-empty/));
  assert.throws(() => toOpenAiMessages([{ role: "assistant", content: null }]), expectLlmError("INVALID_REQUEST", /needs text content/));
  assert.throws(() => toOpenAiMessages([{ role: "assistant", content: null, toolCalls: [{ id: "", name: "x", arguments: {} }] }]),
    expectLlmError("INVALID_REQUEST", /tool-call identifier/));
  assert.throws(() => toOpenAiMessages([{ role: "assistant", content: null, toolCalls: [{ id: "1", name: "bad name", arguments: {} }] }]),
    expectLlmError("INVALID_REQUEST", /invalid tool name/));
  assert.throws(() => toOpenAiMessages([{ role: "tool", toolCallId: "", content: "ok" }]),
    expectLlmError("INVALID_REQUEST", /tool-call identifier/));
  const badRole = { role: "developer", content: "x" } as unknown as LlmMessage;
  assert.throws(() => toOpenAiMessages([badRole]), expectLlmError("INVALID_REQUEST", /Unsupported message role/));
});

test("request construction sets model, messages, tools, tool choice and streaming headers", () => {
  const built = buildChatRequest(CONFIG, {
    messages: [{ role: "user", content: "Use the demo tool." }],
    tools: [TOOL],
    maxTokens: 256
  });
  assert.equal(built.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(built.headers.Authorization, "Bearer " + SECRET_KEY);
  assert.equal(built.headers["Content-Type"], "application/json");
  assert.equal(built.headers.Accept, "application/json");
  const body = JSON.parse(built.body) as Record<string, unknown>;
  assert.equal(body.model, CONFIG.model);
  assert.equal(body.max_tokens, 256);
  assert.equal(body.tool_choice, "auto");
  assert.deepEqual(body.tools, [mcpToolToOpenAiTool(TOOL)]);
  assert.equal(body.stream, undefined);
  assert.deepEqual(body.messages, [{ role: "user", content: "Use the demo tool." }]);
  assert.equal(built.body.includes(SECRET_KEY), false);

  const streamed = buildChatRequest(CONFIG, { messages: [{ role: "user", content: "Hello" }] }, { stream: true });
  assert.equal(streamed.headers.Accept, "text/event-stream");
  assert.equal((JSON.parse(streamed.body) as Record<string, unknown>).stream, true);
  assert.equal((JSON.parse(streamed.body) as Record<string, unknown>).tools, undefined);
  assert.equal((JSON.parse(streamed.body) as Record<string, unknown>).tool_choice, undefined);

  assert.throws(() => buildChatRequest(CONFIG, {
    messages: [{ role: "user", content: "Hello" }],
    toolChoice: "required"
  }), expectLlmError("INVALID_REQUEST", /requires at least one tool/));
  assert.throws(() => buildChatRequest(CONFIG, {
    messages: [{ role: "user", content: "Hello" }],
    tools: [TOOL],
    toolChoice: { name: "other_tool" }
  }), expectLlmError("INVALID_REQUEST", /toolChoice/));
  assert.throws(() => buildChatRequest(CONFIG, {
    messages: [{ role: "user", content: "Hello" }],
    maxTokens: 0
  }), expectLlmError("INVALID_REQUEST", /maxTokens/));
});

test("completion parsing extracts content, tool calls, identifiers, arguments and usage", () => {
  const parsed = parseChatCompletion(completionBody({ content: " ready " }));
  assert.equal(parsed.model, "nvidia/nemotron-3.5-super-vl:free");
  assert.equal(parsed.content, " ready ");
  assert.deepEqual(parsed.toolCalls, []);
  assert.equal(parsed.finishReason, "stop");
  assert.deepEqual(parsed.usage, { promptTokens: 10, completionTokens: 5, totalTokens: 15, cost: null });

  const withTool = parseChatCompletion(completionBody({
    content: null,
    tool_calls: [{
      id: "call-1",
      type: "function",
      function: { name: "lookup_demo_delivery", arguments: "{\"kitchenId\":\"K-101\",\"minutes\":25}" }
    }]
  }));
  assert.equal(withTool.content, null);
  assert.equal(withTool.finishReason, "tool_calls");
  assert.deepEqual(withTool.toolCalls, [{
    id: "call-1",
    name: "lookup_demo_delivery",
    arguments: { kitchenId: "K-101", minutes: 25 }
  }]);

  assert.throws(() => parseChatCompletion(null), expectLlmError("MALFORMED_RESPONSE", /unexpected response/));
  assert.throws(() => parseChatCompletion({ choices: [] }), expectLlmError("MALFORMED_RESPONSE", /model ID/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [] }), expectLlmError("MALFORMED_RESPONSE", /choices/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{}] }), expectLlmError("MALFORMED_RESPONSE", /assistant message/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { content: 5 } }] }),
    expectLlmError("MALFORMED_RESPONSE", /non-text/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { tool_calls: "no" } }] }),
    expectLlmError("MALFORMED_RESPONSE", /tool call data/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { tool_calls: [{ id: "1", function: { name: "x" } }] } }] }),
    expectLlmError("INVALID_TOOL_ARGUMENTS", /not a JSON string/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { tool_calls: [{ id: "1", function: { name: "bad name", arguments: "{}" } }] } }] }),
    expectLlmError("MALFORMED_RESPONSE", /invalid tool name/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { tool_calls: [{ id: "", function: { name: "x", arguments: "{}" } }] } }] }),
    expectLlmError("MALFORMED_RESPONSE", /identifier/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { tool_calls: [{ id: "1", function: { name: "x", arguments: "{not json" } }] } }] }),
    expectLlmError("INVALID_TOOL_ARGUMENTS", /invalid JSON arguments/));
  assert.throws(() => parseChatCompletion({ model: "m", choices: [{ message: { tool_calls: [{ id: "1", function: { name: "x", arguments: "[]" } }] } }] }),
    expectLlmError("INVALID_TOOL_ARGUMENTS", /non-object JSON arguments/));
  assert.throws(() => parseChatCompletion({ error: { message: "provider failure" } }),
    expectLlmError("PROVIDER_UNAVAILABLE", /returned an error/));
});

test("provider HTTP errors map to safe codes without retries or leaked credentials", async () => {
  const cases: [number, string, string][] = [
    [400, "{\"error\":{\"message\":\"bad request with " + SECRET_KEY + "\"}}", "INVALID_REQUEST"],
    [400, "{\"error\":{\"message\":\"model is not available\"}}", "UNSUPPORTED_MODEL"],
    [401, "{\"error\":{\"message\":\"invalid key " + SECRET_KEY + "\"}}", "AUTHENTICATION"],
    [402, "{\"error\":{\"message\":\"insufficient credits\"}}", "PAYMENT_REQUIRED"],
    [403, "{\"error\":{\"message\":\"forbidden\"}}", "FORBIDDEN"],
    [404, "{\"error\":{\"message\":\"not found\"}}", "UNSUPPORTED_MODEL"],
    [429, "{\"error\":{\"message\":\"rate limited\"}}", "RATE_LIMITED"],
    [500, "{\"error\":{\"message\":\"server error\"}}", "PROVIDER_UNAVAILABLE"],
    [503, "upstream unavailable", "PROVIDER_UNAVAILABLE"]
  ];
  for (const [status, body, code] of cases) {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(body, { status, headers: { "Content-Type": "application/json" } });
    };
    let caught: unknown;
    try {
      await chatCompletion(CONFIG, { messages: [{ role: "user", content: "Hello" }] }, { fetch: fetchImpl, timeoutMs: 1000 });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof LlmError);
    assert.equal(caught.code, code);
    assert.equal(caught.message.includes(SECRET_KEY), false);
    assert.equal(caught.message.includes("insufficient credits"), false);
    assert.equal(caught.message.includes("bad request"), false);
    assert.equal(calls, 1);
  }
});

test("provider success, malformed JSON, network failure and request construction are handled safely", async () => {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    seen.push({
      url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      headers: new Headers(init?.headers),
      body: JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>
    });
    return new Response(JSON.stringify(completionBody({ content: "ready" })), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  const result = await chatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Reply ready" }],
    tools: [TOOL],
    maxTokens: 128
  }, { fetch: fetchImpl, timeoutMs: 1000 });
  assert.equal(result.content, "ready");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(seen[0].headers.get("authorization"), "Bearer " + SECRET_KEY);
  assert.equal(seen[0].headers.get("content-type"), "application/json");
  assert.equal(seen[0].body.model, CONFIG.model);
  assert.equal(seen[0].body.max_tokens, 128);
  assert.equal(Array.isArray(seen[0].body.tools), true);
  assert.equal(JSON.stringify(seen[0].body.messages).includes(SECRET_KEY), false);

  const malformedJson = await chatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, {
    fetch: async () => new Response("{not json", { status: 200 }),
    timeoutMs: 1000
  }).catch((error: unknown) => error);
  assert.ok(malformedJson instanceof LlmError);
  assert.equal(malformedJson.code, "MALFORMED_RESPONSE");

  const network = await chatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, {
    fetch: async () => {
      throw new Error("connect failed for key " + SECRET_KEY);
    },
    timeoutMs: 1000
  }).catch((error: unknown) => error);
  assert.ok(network instanceof LlmError);
  assert.equal(network.code, "NETWORK");
  assert.equal(network.message.includes(SECRET_KEY), false);

  assert.equal(DEFAULT_LLM_TIMEOUT_MS, 30_000);
  await assert.rejects(
    chatCompletion(CONFIG, { messages: [{ role: "user", content: "Hello" }] }, { fetch: fetchImpl, timeoutMs: 0 }),
    expectLlmError("INVALID_REQUEST", /timeoutMs/)
  );
  await assert.rejects(
    chatCompletion(CONFIG, { messages: [{ role: "user", content: "Hello" }] }, { fetch: fetchImpl, timeoutMs: 120_001 }),
    expectLlmError("INVALID_REQUEST", /timeoutMs/)
  );
});

test("timeout and external cancellation abort the provider request with distinct codes", async () => {
  const hangingFetch: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("aborted", "AbortError"));
    }, { once: true });
  });

  const timedOut = await chatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, { fetch: hangingFetch, timeoutMs: 20 }).catch((error: unknown) => error);
  assert.ok(timedOut instanceof LlmError);
  assert.equal(timedOut.code, "TIMEOUT");

  const controller = new AbortController();
  const pending = chatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, { fetch: hangingFetch, timeoutMs: 5000, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  const aborted = await pending.catch((error: unknown) => error);
  assert.ok(aborted instanceof LlmError);
  assert.equal(aborted.code, "ABORTED");

  let fetchCalls = 0;
  const preAborted = await chatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, {
    fetch: async () => {
      fetchCalls += 1;
      return new Response("{}", { status: 200 });
    },
    timeoutMs: 1000,
    signal: controller.signal
  }).catch((error: unknown) => error);
  assert.ok(preAborted instanceof LlmError);
  assert.equal(preAborted.code, "ABORTED");
  assert.equal(fetchCalls, 0);
});

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/event-stream" }
  });
}

function chunkLine(delta: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return "data: " + JSON.stringify({
    id: "gen-stream-1",
    model: "nvidia/nemotron-3.5-super-vl:free",
    choices: [{ index: 0, delta, finish_reason: null }],
    ...extra
  }) + "\n\n";
}

test("streaming yields text deltas and a final completion with tool calls", async () => {
  const chunks = [
    chunkLine({ role: "assistant", content: "" }),
    chunkLine({ content: "The " }),
    chunkLine({ content: "window is 25 minutes." }),
    "data: {\"id\":\"gen-stream-1\",\"model\":\"nvidia/nemotron-3.5-super-vl:free\",\"choices\":[{\"index\":0,\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_9\",\"type\":\"function\",\"function\":{\"name\":\"lookup_demo_delivery\",\"arguments\":\"{\\\"kitchenId\\\":\"}}]},\"finish_reason\":null}]}\n\n",
    "data: {\"id\":\"gen-stream-1\",\"model\":\"nvidia/nemotron-3.5-super-vl:free\",\"choices\":[{\"index\":0,\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"arguments\":\"\\\"K-101\\\",\\\"minutes\\\":25}\"}}]},\"finish_reason\":\"tool_calls\"}]}\n\n",
    "data: [DONE]\n\n"
  ];
  let calls = 0;
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls += 1;
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
    assert.equal(body.stream, true);
    assert.equal(new Headers(init?.headers).get("accept"), "text/event-stream");
    return sseResponse([chunks.slice(0, 2).join(""), chunks.slice(2).join("")]);
  };
  const events: LlmStreamEvent[] = [];
  for await (const event of streamChatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Stream a reply." }],
    tools: [TOOL],
    maxTokens: 128
  }, { fetch: fetchImpl, timeoutMs: 1000 })) {
    events.push(event);
  }
  assert.equal(calls, 1);
  const text = events.filter(event => event.type === "text").map(event => event.type === "text" ? event.text : "").join("");
  assert.equal(text, "The window is 25 minutes.");
  const done = events.at(-1);
  assert.ok(done && done.type === "done");
  assert.equal(done.completion.model, "nvidia/nemotron-3.5-super-vl:free");
  assert.equal(done.completion.content, "The window is 25 minutes.");
  assert.equal(done.completion.finishReason, "tool_calls");
  assert.deepEqual(done.completion.toolCalls, [{
    id: "call_9",
    name: "lookup_demo_delivery",
    arguments: { kitchenId: "K-101", minutes: 25 }
  }]);
});

test("streaming rejects malformed chunks, invalid tool arguments, HTTP errors and empty streams", async () => {
  const streamWith = (response: Response) => streamChatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, { fetch: async () => response, timeoutMs: 1000 });

  await assert.rejects(async () => {
    for await (const event of streamWith(sseResponse(["data: {not json\n\n"]))) void event;
  }, expectLlmError("MALFORMED_RESPONSE", /malformed stream chunk/));

  await assert.rejects(async () => {
    const badArgs = "data: " + JSON.stringify({
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", function: { name: "lookup_demo_delivery", arguments: "{bad" } }] }, finish_reason: "tool_calls" }]
    }) + "\n\ndata: [DONE]\n\n";
    for await (const event of streamWith(sseResponse([badArgs]))) void event;
  }, expectLlmError("INVALID_TOOL_ARGUMENTS", /invalid JSON arguments/));

  await assert.rejects(async () => {
    for await (const event of streamWith(new Response("{\"error\":{\"message\":\"rate limited\"}}", { status: 429 }))) void event;
  }, expectLlmError("RATE_LIMITED"));

  await assert.rejects(async () => {
    for await (const event of streamWith(sseResponse([]))) void event;
  }, expectLlmError("MALFORMED_RESPONSE", /empty stream/));

  await assert.rejects(async () => {
    const noModel = "data: " + JSON.stringify({ choices: [{ delta: { content: "hi" } }] }) + "\n\ndata: [DONE]\n\n";
    for await (const event of streamWith(sseResponse([noModel]))) void event;
  }, expectLlmError("MALFORMED_RESPONSE", /model ID/));
});

test("streaming timeout and cancellation return safe errors", async () => {
  const hangingFetch: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
  });
  await assert.rejects(async () => {
    for await (const event of streamChatCompletion(CONFIG, {
      messages: [{ role: "user", content: "Hello" }]
    }, { fetch: hangingFetch, timeoutMs: 20 })) void event;
  }, expectLlmError("TIMEOUT"));

  const controller = new AbortController();
  const stream = streamChatCompletion(CONFIG, {
    messages: [{ role: "user", content: "Hello" }]
  }, { fetch: hangingFetch, timeoutMs: 5000, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(async () => {
    for await (const event of stream) void event;
  }, expectLlmError("ABORTED"));
});
