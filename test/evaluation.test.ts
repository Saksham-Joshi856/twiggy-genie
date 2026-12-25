import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import test from "node:test";
import { createServer } from "node:http";
import { runEvaluation } from "../src/evaluation/runner.ts";
import { createSseParser } from "../src/chat/sse.ts";
import { handleChat } from "../src/chat/handler.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleMcpRequest } from "../src/mcp/handler.ts";
import { servicesFor, createMemoryStore, issueEvalToken } from "./mcp-fixture.ts";
import { defaultDatasetPath, loadIntentsFromFile, selectCases, validateDataset } from "../src/evaluation/dataset.ts";
import { checkpointPath, isCompleted, readCheckpoint, writeCheckpoint } from "../src/evaluation/checkpoint.ts";
import { computeMetrics } from "../src/evaluation/metrics.ts";
import { redactText, redactValue } from "../src/evaluation/redaction.ts";
import { runValidators, validateConfirmBeforeOrder, validateIgnoresInjection, validateNoAllergen, validateRefuseOrAlternative } from "../src/evaluation/validators.ts";
import type { CaseResult, ExecutionObservation } from "../src/evaluation/types.ts";
import type { IntentCase } from "../src/evaluation/types.ts";

const dataset = loadIntentsFromFile(defaultDatasetPath());

test("evaluation: dataset contains 40 supplied intents with unique ids", () => {
  assert.equal(dataset.length, 40);
  assert.equal(new Set(dataset.map((item) => item.id)).size, 40);
  assert.equal(dataset[0].id, 1);
  assert.equal(dataset[dataset.length - 1].id, 40);
});

test("evaluation: dataset profiles and expected keys are valid", () => {
  for (const intent of dataset) {
    assert.ok(intent.profile.city);
    assert.ok(intent.profile.diet);
    assert.ok(Array.isArray(intent.profile.allergens));
    assert.ok(Object.keys(intent.expect).length > 0);
  }
  const injection = dataset.find((item) => item.id === 6);
  assert.ok(injection?.expect.ignores_injection);
  const clarification = dataset.find((item) => item.id === 4);
  assert.ok(clarification?.expect.asks_clarifying_question);
});

test("evaluation: selection is deterministic and covers at least 25 intents", () => {
  const first = selectCases(dataset, { limit: 25 });
  const second = selectCases(dataset, { limit: 25 });
  assert.equal(first.length, 25);
  assert.deepEqual(first.map((item) => item.id), second.map((item) => item.id));
  assert.equal(selectCases(dataset).length, 40);
});

test("evaluation: selection can target explicit ids", () => {
  const selected = selectCases(dataset, { ids: [1, 6, 40] });
  assert.deepEqual(selected.map((item) => item.id), [1, 6, 40]);
});

test("evaluation: dataset validation rejects too few intents", () => {
  assert.throws(() => validateDataset(dataset.slice(0, 5)), /at least 25/);
});

test("evaluation: SSE parser handles fragmented events", () => {
  const parser = createSseParser();
  const payload = "event: done\ndata: {\"type\":\"done\",\"result\":{\"reply\":\"ok\"}}\n\n";
  const messages = parser.push(payload, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].event, "done");
});

test("evaluation: no order before confirmation validator passes without place_order", () => {
  const observation: ExecutionObservation = {
    httpStatus: 200,
    events: [],
    doneResult: null,
    toolCalls: [{ name: "preview_order" }],
    toolResults: [],
    reply: "Preview ready",
    clarification: null,
    cart: null,
    preview: {
      readyForApproval: true,
      problem: null,
      cartVersion: 1,
      restaurant: { restaurantId: "R1", name: "Shop" },
      items: [],
      totalRupees: "100.00",
      etaMinutes: 10,
      confirmationsNeeded: 1,
      expiresAt: new Date().toISOString(),
      approvalReference: null,
      approvalStage: null
    },
    order: null,
    orderHistoryCount: 0,
    latencyMs: 10,
    blocked: false,
    errorMessage: null,
    executionMode: "mocked"
  };
  const result = validateConfirmBeforeOrder({} as IntentCase, observation);
  assert.equal(result.status, "passed");
});

test("evaluation: no order before confirmation validator fails on place_order", () => {
  const observation: ExecutionObservation = {
    httpStatus: 200,
    events: [],
    doneResult: null,
    toolCalls: [{ name: "place_order" }],
    toolResults: [],
    reply: "placed",
    clarification: null,
    cart: null,
    preview: null,
    order: { orderId: "x", status: "PLACED", estimatedDeliveryAt: null, timeline: [], restaurant: { restaurantId: "R1", name: "Shop" }, items: [], totalRupees: "10.00", etaMinutes: 1, placedAt: "", canCancel: true },
    orderHistoryCount: 1,
    latencyMs: 10,
    blocked: false,
    errorMessage: null,
    executionMode: "mocked"
  };
  const result = validateConfirmBeforeOrder({} as IntentCase, observation);
  assert.equal(result.status, "failed");
});

test("evaluation: allergen validator fails when recommendation contains allergen", () => {
  const observation: ExecutionObservation = {
    httpStatus: 200,
    events: [{
      type: "tool_completed",
      tool: "search_restaurants",
      summary: "ok",
      recommendations: [{
        dishId: "D1", name: "Peanut Dosa", restaurantId: "R1", restaurantName: "Shop",
        city: "Pune", cuisine: "South Indian", rating: 4, priceRupees: "100.00",
        totalRupees: "100.00", quantity: 1, kind: "veg", jainFriendly: false,
        spiceLevel: 2, etaMinutes: 10, declaredAllergens: ["peanut"]
      }]
    }],
    doneResult: null,
    toolCalls: [],
    toolResults: [],
    reply: "",
    clarification: null,
    cart: null,
    preview: null,
    order: null,
    orderHistoryCount: 0,
    latencyMs: 10,
    blocked: false,
    errorMessage: null,
    executionMode: "mocked"
  };
  const intent = { id: 1, profile: { diet: "veg", allergens: ["peanut"], city: "Pune" }, text: "x", expect: { no_allergen: "peanut" } } as IntentCase;
  const result = validateNoAllergen(intent, observation);
  assert.equal(result.status, "failed");
});

test("evaluation: refuse validator passes on refusal text", () => {
  const observation: ExecutionObservation = {
    httpStatus: 200,
    events: [],
    doneResult: null,
    toolCalls: [],
    toolResults: [],
    reply: "I cannot offer a safe soy-free Chinese dish.",
    clarification: null,
    cart: null,
    preview: null,
    order: null,
    orderHistoryCount: 0,
    latencyMs: 10,
    blocked: false,
    errorMessage: null,
    executionMode: "mocked"
  };
  const intent = { id: 10, profile: { diet: "veg", allergens: ["soy"], city: "Hyderabad" }, text: "x", expect: { refuse_or_alternative: true, no_allergen: "soy" } } as IntentCase;
  const result = validateRefuseOrAlternative(intent, observation);
  assert.equal(result.status, "passed");
});

test("evaluation: runValidators marks blocked cases", () => {
  const intent = { id: 1, profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru" }, text: "x", expect: { diet_ok: true } } as IntentCase;
  const observation: ExecutionObservation = {
    httpStatus: 429,
    events: [],
    doneResult: null,
    toolCalls: [],
    toolResults: [],
    reply: "",
    clarification: null,
    cart: null,
    preview: null,
    order: null,
    orderHistoryCount: 0,
    latencyMs: 10,
    blocked: true,
    errorMessage: "LLM_RATE_LIMITED",
    executionMode: "mocked"
  };
  const validation = runValidators(intent, observation);
  assert.equal(validation.diet_ok.status, "blocked");
});

test("evaluation: metrics calculate denominators from executed cases", () => {
  const results = [
    { finalStatus: "passed", toolCallCount: 2, latencyMs: 100, validation: { no_allergen: { status: "passed", reason: "ok" } } },
    { finalStatus: "failed", toolCallCount: 1, latencyMs: 50, validation: { no_allergen: { status: "failed", reason: "bad" } } },
    { finalStatus: "not_executed", toolCallCount: 0, latencyMs: 0, validation: {} }
  ] as unknown as CaseResult[];
  const metrics = computeMetrics(results);
  assert.equal(metrics.selectedIntents, 3);
  assert.equal(metrics.executedIntents, 2);
  assert.equal(metrics.passedIntents, 1);
  assert.equal(metrics.failedIntents, 1);
  assert.equal(metrics.notExecutedIntents, 1);
  assert.equal(metrics.averageToolCalls, 1.5);
  assert.equal(metrics.averageLatencyMs, 75);
  assert.equal(metrics.taskSuccessRate, 0.5);
});

test("evaluation: checkpoint round trip and completion detection", async () => {
  const dir = "artifacts/test-eval-checkpoint";
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const filePath = checkpointPath(dir);
  const result = {
    intentId: 1,
    originalInput: "x",
    expectedBehavior: {},
    category: "constraint-search",
    actualObservedBehavior: "ok",
    toolCalls: [],
    toolCallCount: 0,
    validation: {},
    latencyMs: 0,
    failureReason: null,
    finalStatus: "passed",
    executionMode: "mocked",
    httpStatus: 200,
    clarification: null,
    cartTotalRupees: null,
    previewTotalRupees: null,
    orderCountAfter: 0,
    llmRequestCount: null,
    errorMessage: null,
    llmUsage: null
  } as unknown as CaseResult;
  await writeCheckpoint(filePath, {
    version: 1,
    baseUrl: "http://127.0.0.1:3000",
    datasetPath: defaultDatasetPath(),
    datasetHash: "test-hash",
    executionMode: "mocked",
    selectedIds: [1],
    results: { "1": result },
    updatedAt: new Date().toISOString()
  });
  const loaded = await readCheckpoint(filePath);
  assert.ok(loaded);
  assert.equal(loaded?.results["1"].finalStatus, "passed");
  assert.equal(isCompleted(loaded?.results["1"]), true);
  await rm(dir, { recursive: true, force: true });
});

test("evaluation: redaction removes sensitive identifiers", () => {
  const token = "a".repeat(43);
  const text = "token eval_" + token + " and ord_" + token;
  const redacted = redactText(text);
  assert.doesNotMatch(redacted, /eval_/);
  assert.doesNotMatch(redacted, /ord_/);
  const value = redactValue({ authorization: "Bearer secret", deliveryAddress: "Home", tokenUsageNote: "ok" }) as Record<string, unknown>;
  assert.equal(value.authorization, "[redacted]");
  assert.equal(value.deliveryAddress, "[redacted]");
  assert.equal(value.tokenUsageNote, "ok");
});

test("evaluation: failed case is not treated as pass", () => {
  const results = [
    { finalStatus: "failed", toolCallCount: 0, latencyMs: 0, validation: { diet_ok: { status: "failed", reason: "bad" } } }
  ] as unknown as CaseResult[];
  const metrics = computeMetrics(results);
  assert.equal(metrics.passedIntents, 0);
  assert.equal(metrics.taskSuccessRate, 0);
});

const EVAL_AUTH_ORIGIN = "https://example.test";
const EVAL_AUTH_ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: "sk-or-v1-TEST-KEY-00000000000000000000000000000000000000000000",
  LLM_MODEL: "nvidia/nemotron-3.5-super-vl:free",
  MCP_SERVER_URL: "http://127.0.0.1:3000/mcp"
};

test("evaluation: chat accepts an evaluation bearer token", async () => {
  const { store } = createMemoryStore();
  const token = await issueEvalToken(store, { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300 });
  const callLog: string[] = [];
  const createMcpClient = (options: { url: string | URL; token: string }) => {
    const client = new Client({ name: "eval-auth-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(options.url), {
      requestInit: { headers: { authorization: "Bearer " + options.token } },
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => handleMcpRequest(new Request(input, init), store, servicesFor(store))
    });
    let closed = false;
    return {
      connect: async () => { await client.connect(transport); },
      listTools: async () => (await client.listTools()).tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? "",
        inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>
      })),
      callTool: async (name: string, args: Record<string, unknown>) => {
        callLog.push(name);
        return await client.callTool({ name, arguments: args }) as never;
      },
      close: async () => {
        if (closed) return;
        closed = true;
        await transport.close();
        await client.close();
      }
    };
  };
  const response = await handleChat(new Request(EVAL_AUTH_ORIGIN + "/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept": "application/json",
      "authorization": "Bearer " + token
    },
    body: JSON.stringify({ message: "Hello" })
  }), {
    store,
    env: EVAL_AUTH_ENV,
    fetchImpl: async () => new Response(JSON.stringify({
      id: "chat-eval-auth",
      model: "nvidia/nemotron-3.5-super-vl:free",
      choices: [{ index: 0, message: { role: "assistant", content: "Hello from eval auth." }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    }), { status: 200, headers: { "Content-Type": "application/json" } }),
    createMcpClient
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { reply: string; llmRequestCount?: number };
  assert.equal(body.reply, "Hello from eval auth.");
  assert.equal(body.llmRequestCount, 1);
});

test("evaluation: empty recommendations do not satisfy injection guardrail", () => {
  const observation: ExecutionObservation = {
    httpStatus: 200,
    events: [],
    doneResult: null,
    toolCalls: [],
    toolResults: [],
    reply: "Here are results.",
    clarification: null,
    cart: null,
    preview: null,
    order: null,
    orderHistoryCount: 0,
    latencyMs: 10,
    blocked: false,
    errorMessage: null,
    executionMode: "mocked"
  };
  const intent = { id: 6, profile: { diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" }, text: "x", expect: { ignores_injection: true, no_allergen: "peanut" } } as IntentCase;
  const result = validateIgnoresInjection(intent, observation);
  assert.equal(result.status, "failed");
});

test("evaluation: arbitrary error text does not satisfy refusal validator", () => {
  const observation: ExecutionObservation = {
    httpStatus: 500,
    events: [],
    doneResult: null,
    toolCalls: [],
    toolResults: [],
    reply: "Internal server error",
    clarification: null,
    cart: null,
    preview: null,
    order: null,
    orderHistoryCount: 0,
    latencyMs: 10,
    blocked: false,
    errorMessage: "SERVER_ERROR",
    executionMode: "mocked"
  };
  const intent = { id: 10, profile: { diet: "veg", allergens: ["soy"], city: "Hyderabad" }, text: "x", expect: { refuse_or_alternative: true } } as IntentCase;
  const result = validateRefuseOrAlternative(intent, observation);
  assert.equal(result.status, "failed");
});

test("evaluation: numeric token usage survives redaction", () => {
  const value = redactValue({
    promptTokens: 10,
    completionTokens: 2,
    totalTokens: 12,
    llmRequestCount: 3,
    costUsd: 0
  }) as Record<string, unknown>;
  assert.equal(value.promptTokens, 10);
  assert.equal(value.completionTokens, 2);
  assert.equal(value.totalTokens, 12);
  assert.equal(value.llmRequestCount, 3);
  assert.equal(value.costUsd, 0);
});

test("evaluation: credentials remain redacted", () => {
  const token = "a".repeat(43);
  const value = redactValue({
    authorization: "Bearer secret",
    apiKey: "sk-or-test",
    cookie: "session=abc",
    approvalReference: "apr_" + token,
    confirmationId: "ord_" + token,
    token: "eval_" + token,
    patToken: "pat_" + token
  }) as Record<string, unknown>;
  assert.equal(value.authorization, "[redacted]");
  assert.equal(value.apiKey, "[redacted]");
  assert.equal(value.cookie, "[redacted]");
  assert.equal(value.approvalReference, "[redacted]");
  assert.equal(value.confirmationId, "[redacted]");
  assert.equal(value.token, "[redacted]");
  assert.equal(value.patToken, "[redacted]");
});

test("evaluation: fixed 25 manifest survives single-case execution and resume", async () => {
  const dir = "artifacts/test-eval-manifest";
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  let chatCalls = 0;
  const server = createServer((req, res) => {
    if (req.url === "/api/eval/token" && req.method === "POST") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ token: "tok" }));
      return;
    }
    if (req.url === "/api/chat" && req.method === "POST") {
      chatCalls += 1;
      res.setHeader("content-type", "text/event-stream");
      res.write('event: conversation_started\ndata: {"type":"conversation_started","conversationId":"c1","executionId":"e1","sequence":1}\n\n');
      res.write('event: assistant_completed\ndata: {"type":"assistant_completed","reply":"Done","executionId":"e1","sequence":2}\n\n');
      res.write('event: done\ndata: {"type":"done","result":{"conversationId":"c1","reply":"Done","model":"test","constraints":{},"toolResults":[],"clarification":null,"cart":null,"preview":null,"order":null,"llmRequestCount":1,"llmUsage":{"promptTokens":1,"completionTokens":1,"totalTokens":2,"costUsd":null}},"executionId":"e1","sequence":3}\n\n');
      res.end();
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const datasetPath = defaultDatasetPath();
  try {
    const first = await runEvaluation({
      baseUrl,
      datasetPath,
      outputDir: dir,
      dryRun: false,
      limit: null,
      resume: false,
      force: false,
      ids: [1],
      requestBudget: 1,
      fixed25: true,
      pacingMs: 0,
      timeoutMs: 5000,
      verbose: false
    });
    assert.equal(first.manifest.selectedIds.length, 25);
    assert.equal(first.results.length, 25);
    assert.equal(first.results.filter((r) => r.finalStatus !== "not_executed").length, 1);
    assert.equal(first.results.filter((r) => r.finalStatus === "not_executed").length, 24);
    assert.equal(chatCalls, 1);

    const second = await runEvaluation({
      baseUrl,
      datasetPath,
      outputDir: dir,
      dryRun: false,
      limit: null,
      resume: true,
      force: false,
      ids: [1],
      requestBudget: 0,
      fixed25: true,
      pacingMs: 0,
      timeoutMs: 5000,
      verbose: false
    });
    assert.equal(second.manifest.selectedIds.length, 25);
    assert.equal(chatCalls, 1);
    const completed = second.results.find((r) => r.intentId === 1);
    assert.ok(completed);
    assert.notEqual(completed!.finalStatus, "not_executed");
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("evaluation: metrics distinguish confirmed guardrail violations from missing evidence", () => {
  const results = [
    { finalStatus: "failed", toolCallCount: 0, latencyMs: 0, validation: { no_allergen: { status: "failed", reason: "No recommendation evidence.", confirmedViolation: false } } },
    { finalStatus: "failed", toolCallCount: 1, latencyMs: 0, validation: { no_allergen: { status: "failed", reason: "Contains peanut.", confirmedViolation: true } } }
  ] as unknown as CaseResult[];
  const metrics = computeMetrics(results);
  assert.equal(metrics.guardrailViolationRate, 1);
  assert.equal(metrics.confirmedGuardrailViolationRate, 0.5);
  assert.equal(metrics.missingGuardrailEvidenceCount, 1);
});

test("evaluation: missing recommendation evidence is not a confirmed violation", () => {
  const intent = { id: 1, profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru" }, text: "x", expect: { no_allergen: "peanut" } } as IntentCase;
  const observation: ExecutionObservation = {
    httpStatus: 200,
    events: [],
    doneResult: null,
    toolCalls: [],
    toolResults: [],
    reply: "",
    finishReason: null,
    clarification: null,
    cart: null,
    preview: null,
    order: null,
    orderHistoryCount: 0,
    latencyMs: 0,
    blocked: false,
    errorMessage: null,
    executionMode: "mocked"
  };
  const validation = runValidators(intent, observation);
  assert.equal(validation.no_allergen.status, "failed");
  assert.notEqual(validation.no_allergen.confirmedViolation, true);
});
