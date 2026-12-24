import assert from "node:assert/strict";
import test from "node:test";
import { resolveLlmConfig } from "../src/llm/config.ts";
import { LlmError } from "../src/llm/errors.ts";
import {
  DEMO_TOOL,
  SMOKE_MODEL_HINT,
  main,
  parseSmokeArgs,
  runLlmSmoke
} from "../scripts/llm-smoke.ts";

const MODEL = "nvidia/nemotron-3.5-super-vl:free";
const SECRET_KEY = "sk-or-v1-SMOKE-SECRET-000000000000000000000000000000000000000000000";
const ENV = {
  LLM_PROVIDER: "openrouter",
  LLM_BASE_URL: "https://openrouter.ai/api/v1",
  LLM_API_KEY: SECRET_KEY,
  LLM_MODEL: MODEL
};

type SeenBody = { model: string; stream?: boolean; messages: { role: string; content: unknown }[]; tools?: unknown[] };

function completion(message: Record<string, unknown>) {
  return new Response(JSON.stringify({
    id: "gen-smoke-1",
    model: MODEL,
    choices: [{ index: 0, message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function streamResponse() {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(
        "data: " + JSON.stringify({ id: "gen-stream", model: MODEL, choices: [{ index: 0, delta: { content: "One, two, three." }, finish_reason: null }] }) + "\n\n" +
        "data: " + JSON.stringify({ id: "gen-stream", model: MODEL, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + "\n\n" +
        "data: [DONE]\n\n"
      ));
      controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function createSuccessFetch(options: { toolArguments?: string; noToolCall?: boolean; failStatus?: number } = {}) {
  const seen: SeenBody[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as SeenBody;
    seen.push(body);
    if (options.failStatus !== undefined) {
      return new Response(JSON.stringify({ error: { message: "failure with " + SECRET_KEY } }), {
        status: options.failStatus,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (body.stream === true) return streamResponse();
    const last = body.messages.at(-1)?.content;
    if (Array.isArray(body.tools)) {
      if (body.messages.some(message => message.role === "tool")) {
        return completion({ role: "assistant", content: "The synthetic delivery window is 25 minutes." });
      }
      if (options.noToolCall) {
        return completion({ role: "assistant", content: "I will not call the tool." });
      }
      return completion({
        role: "assistant",
        content: null,
        tool_calls: [{
          id: "call_smoke_1",
          type: "function",
          function: {
            name: DEMO_TOOL.name,
            arguments: options.toolArguments ?? "{\"kitchenId\":\"K-101\",\"minutes\":25}"
          }
        }]
      });
    }
    if (typeof last === "string" && last.includes("Remember this synthetic code")) {
      return completion({ role: "assistant", content: "ok" });
    }
    if (typeof last === "string" && last.includes("What is the synthetic code")) {
      return completion({ role: "assistant", content: "TIGER-42" });
    }
    return completion({ role: "assistant", content: "ready" });
  };
  return { fetchImpl, seen };
}

test("LLM smoke script rejects arguments and missing configuration with nonzero exit", async () => {
  assert.doesNotThrow(() => parseSmokeArgs([]));
  assert.throws(() => parseSmokeArgs(["--full"]), (error: unknown) => error instanceof LlmError && error.code === "INVALID_REQUEST");

  const logs: string[] = [];
  const errors: string[] = [];
  const noConfig = await main([], {}, { log: line => logs.push(line), error: line => errors.push(line) });
  assert.equal(noConfig, 1);
  assert.match(errors.join("\n"), /CONFIG_MISSING/);

  const badArgs = await main(["--full"], ENV, { log: line => logs.push(line), error: line => errors.push(line) });
  assert.equal(badArgs, 1);
  assert.equal(errors.join("\n").includes(SECRET_KEY), false);
});

test("LLM smoke runs synthetic connectivity, tool calling, multi-turn, continuation and streaming checks", async () => {
  const target = createSuccessFetch();
  const logs: string[] = [];
  const report = await runLlmSmoke(resolveLlmConfig(ENV), {
    fetch: target.fetchImpl,
    timeoutMs: 5000,
    log: line => logs.push(line)
  });
  assert.equal(SMOKE_MODEL_HINT, MODEL);
  assert.equal(report.passed, true);
  assert.deepEqual(report.checks.map(check => [check.name, check.passed]), [
    ["A", true], ["B", true], ["C", true], ["D", true], ["F", true], ["E", true], ["G", true]
  ]);
  assert.deepEqual(report.responseModels, [MODEL]);
  assert.equal(target.seen.length, 6);
  assert.equal(target.seen.filter(body => body.stream === true).length, 1);
  const toolRequest = target.seen.find(body => Array.isArray(body.tools) && body.messages.length === 1);
  assert.ok(toolRequest);
  assert.equal(toolRequest.tools?.length, 1);
  assert.equal(toolRequest.messages[0].content?.toString().includes("lookup_demo_delivery"), true);
  const continuation = target.seen.find(body => body.messages.some(message => message.role === "tool"));
  assert.ok(continuation);
  const text = logs.join("\n");
  assert.equal(text.includes(SECRET_KEY), false);
  assert.match(text, /PASS A/);
  assert.match(text, /PASS G/);
  assert.match(text, /LLM smoke result: PASS \(configured model nvidia\/nemotron-3\.5-super-vl:free/);
});

test("LLM smoke exits zero on full pass and never prints the API key", async () => {
  const target = createSuccessFetch();
  const logs: string[] = [];
  const errors: string[] = [];
  const code = await main([], ENV, {
    fetch: target.fetchImpl,
    timeoutMs: 5000,
    log: line => logs.push(line),
    error: line => errors.push(line)
  });
  assert.equal(code, 0);
  assert.equal(errors.length, 0);
  assert.equal((logs.join("\n") + errors.join("\n")).includes(SECRET_KEY), false);
});

test("LLM smoke fails nonzero without tool calls or with invalid JSON arguments", async () => {
  const noTool = createSuccessFetch({ noToolCall: true });
  const noToolReport = await runLlmSmoke(resolveLlmConfig(ENV), { fetch: noTool.fetchImpl, timeoutMs: 5000 });
  assert.equal(noToolReport.passed, false);
  assert.deepEqual(noToolReport.checks.filter(check => !check.passed).map(check => check.name), ["C", "D", "F"]);

  const badArgs = createSuccessFetch({ toolArguments: "{not json" });
  const badArgsReport = await runLlmSmoke(resolveLlmConfig(ENV), { fetch: badArgs.fetchImpl, timeoutMs: 5000 });
  assert.equal(badArgsReport.passed, false);
  assert.deepEqual(badArgsReport.checks.filter(check => !check.passed).map(check => check.name), ["C", "D", "F"]);

  const badArgsErrors: string[] = [];
  const code = await main([], ENV, {
    fetch: createSuccessFetch({ toolArguments: "{not json" }).fetchImpl,
    timeoutMs: 5000,
    log: () => {},
    error: line => badArgsErrors.push(line)
  });
  assert.equal(code, 1);
  assert.equal(badArgsErrors.join("\n").includes(SECRET_KEY), false);
});

test("LLM smoke reports provider failures safely and exits nonzero", async () => {
  const target = createSuccessFetch({ failStatus: 429 });
  const logs: string[] = [];
  const errors: string[] = [];
  const code = await main([], ENV, {
    fetch: target.fetchImpl,
    timeoutMs: 5000,
    log: line => logs.push(line),
    error: line => errors.push(line)
  });
  assert.equal(code, 1);
  const text = logs.join("\n");
  assert.match(text, /FAIL A .*RATE_LIMITED/);
  assert.match(text, /LLM smoke result: FAIL/);
  assert.equal((text + errors.join("\n")).includes(SECRET_KEY), false);
  assert.equal(text.includes("failure with"), false);
});
