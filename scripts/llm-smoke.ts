// Live connectivity and native tool-calling smoke check for the configured LLM provider.
// Uses only synthetic data. Never prints credentials. Exits nonzero on any failed check.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { resolveLlmConfig, type LlmConfig } from "../src/llm/config.ts";
import { LlmError } from "../src/llm/errors.ts";
import {
  chatCompletion,
  streamChatCompletion,
  type LlmCompletion,
  type LlmMessage,
  type LlmToolCall,
  type McpToolDefinition
} from "../src/llm/provider.ts";

export const SMOKE_MODEL_HINT = "nvidia/nemotron-3.5-super-vl:free";
export const SMOKE_TIMEOUT_MS = 60_000;

export const DEMO_TOOL: McpToolDefinition = {
  name: "lookup_demo_delivery",
  description: "Return a harmless synthetic delivery window for a demo kitchen. Use only for connectivity checks.",
  inputSchema: {
    type: "object",
    properties: {
      kitchenId: {
        type: "string",
        description: "Synthetic kitchen ID, for example K-101."
      },
      minutes: {
        type: "integer",
        description: "Synthetic delivery window in minutes."
      }
    },
    required: ["kitchenId", "minutes"],
    additionalProperties: false
  }
};

export type SmokeCheckName = "A" | "B" | "C" | "D" | "E" | "F" | "G";

export type LlmSmokeIO = {
  fetch?: typeof fetch;
  log?: (line: string) => void;
  error?: (line: string) => void;
  timeoutMs?: number;
};

export type LlmSmokeReport = {
  passed: boolean;
  configuredModel: string;
  responseModels: string[];
  checks: { name: SmokeCheckName; passed: boolean; detail: string }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeErrorDetail(error: unknown, secrets: readonly string[]): string {
  let detail: string;
  if (error instanceof LlmError) {
    detail = error.code + ": " + error.message;
  } else if (error instanceof Error) {
    detail = "unexpected " + error.name;
  } else {
    detail = "unexpected error";
  }
  for (const secret of secrets) {
    if (secret) detail = detail.split(secret).join("[redacted]");
  }
  return detail;
}

export function parseSmokeArgs(args: readonly string[]): void {
  if (args.length > 0) {
    throw new LlmError("INVALID_REQUEST", "The LLM smoke check takes no arguments.");
  }
}

/**
 * Runs the live checks with synthetic data: A connectivity, B basic response,
 * C native tool calling, D valid JSON arguments, E multi-turn conversation,
 * F tool-result continuation and G streaming.
 */
export async function runLlmSmoke(
  config: LlmConfig,
  options: { fetch?: typeof fetch; timeoutMs?: number; log?: (line: string) => void } = {}
): Promise<LlmSmokeReport> {
  const secrets = [config.apiKey];
  const log = options.log ?? (() => {});
  const timeoutMs = options.timeoutMs ?? SMOKE_TIMEOUT_MS;
  const fetchImpl = options.fetch ?? fetch;
  const checks: LlmSmokeReport["checks"] = [];
  const responseModels = new Set<string>();

  const noteModel = (completion: LlmCompletion) => {
    if (completion.model) responseModels.add(completion.model);
  };
  const fail = (name: SmokeCheckName, error: unknown, prefix = "") => {
    const detail = safeErrorDetail(error, secrets);
    checks.push({ name, passed: false, detail });
    log("FAIL " + name + " " + prefix + detail);
  };
  const pass = (name: SmokeCheckName, detail: string) => {
    checks.push({ name, passed: true, detail });
    log("PASS " + name + " " + detail);
  };

  // A and B: connectivity and a basic natural-language reply.
  let basic: LlmCompletion;
  try {
    basic = await chatCompletion(config, {
      messages: [
        { role: "system", content: "You are a concise assistant for a provider connectivity check." },
        { role: "user", content: "Reply with the single word: ready" }
      ],
      maxTokens: 512
    }, { fetch: fetchImpl, timeoutMs });
    noteModel(basic);
    pass("A", "Connected to the provider; response model " + basic.model);
  } catch (error) {
    fail("A", error, "Connectivity check failed: ");
    fail("B", error, "Skipped because connectivity failed: ");
    log("LLM smoke result: FAIL (configured model " + config.model + ")");
    return { passed: false, configuredModel: config.model, responseModels: [...responseModels], checks };
  }
  if (typeof basic.content === "string" && basic.content.trim().length > 0) {
    pass("B", "Basic natural-language response received (" + basic.content.trim().length + " characters)");
  } else {
    fail("B", new LlmError("MALFORMED_RESPONSE", "The provider returned no assistant text."), "Basic response failed: ");
  }

  // C and D: native tool calling with a harmless synthetic tool and valid JSON arguments.
  let toolCompletion: LlmCompletion | null = null;
  let firstCall: LlmToolCall | null = null;
  const toolPrompt: LlmMessage = {
    role: "user",
    content: "Call the lookup_demo_delivery tool with kitchenId K-101 and minutes 25. Do not answer without calling the tool."
  };
  try {
    toolCompletion = await chatCompletion(config, {
      messages: [toolPrompt],
      tools: [DEMO_TOOL],
      toolChoice: "auto",
      maxTokens: 512
    }, { fetch: fetchImpl, timeoutMs });
    noteModel(toolCompletion);
    const call = toolCompletion.toolCalls[0];
    if (!call) {
      fail("C", new LlmError("MALFORMED_RESPONSE", "The provider returned no tool call."), "Native tool calling failed: ");
      fail("D", new LlmError("INVALID_TOOL_ARGUMENTS", "No tool call was returned."), "JSON arguments skipped: ");
    } else if (call.name !== DEMO_TOOL.name) {
      fail("C", new LlmError("MALFORMED_RESPONSE", "The provider called an unexpected tool name."), "Native tool calling failed: ");
      fail("D", new LlmError("INVALID_TOOL_ARGUMENTS", "The tool name did not match."), "JSON arguments skipped: ");
    } else {
      firstCall = call;
      pass("C", "Native tool call returned name " + call.name + " with a non-empty identifier");
      if (isRecord(call.arguments) && call.arguments.kitchenId === "K-101" && call.arguments.minutes === 25) {
        pass("D", "Tool-call arguments parsed as valid JSON with kitchenId K-101 and minutes 25");
      } else {
        fail("D", new LlmError("INVALID_TOOL_ARGUMENTS", "Tool-call arguments did not match the requested values."), "JSON arguments failed: ");
      }
    }
  } catch (error) {
    fail("C", error, "Native tool calling failed: ");
    fail("D", error, "JSON arguments skipped: ");
  }

  // F: tool-result continuation after the assistant tool call.
  if (toolCompletion && firstCall) {
    try {
      const continued = await chatCompletion(config, {
        messages: [
          toolPrompt,
          { role: "assistant", content: toolCompletion.content, toolCalls: toolCompletion.toolCalls },
          {
            role: "tool",
            toolCallId: firstCall.id,
            content: JSON.stringify({ ok: true, kitchenId: "K-101", windowMinutes: 25, note: "synthetic test result" })
          }
        ],
        tools: [DEMO_TOOL],
        toolChoice: "auto",
        maxTokens: 512
      }, { fetch: fetchImpl, timeoutMs });
      noteModel(continued);
      if (typeof continued.content === "string" && continued.content.trim().length > 0) {
        pass("F", "Tool-result continuation returned a final assistant response");
      } else {
        fail("F", new LlmError("MALFORMED_RESPONSE", "The provider returned no final assistant text."), "Tool-result continuation failed: ");
      }
    } catch (error) {
      fail("F", error, "Tool-result continuation failed: ");
    }
  } else {
    fail("F", new LlmError("INVALID_TOOL_ARGUMENTS", "No tool call was available to continue."), "Tool-result continuation skipped: ");
  }

  // E: multi-turn conversation retaining a synthetic code from the previous turn.
  try {
    const turnOneMessages: LlmMessage[] = [
      { role: "user", content: "Remember this synthetic code: TIGER-42. Reply with ok." }
    ];
    const turnOne = await chatCompletion(config, {
      messages: turnOneMessages,
      maxTokens: 512
    }, { fetch: fetchImpl, timeoutMs });
    noteModel(turnOne);
    const turnTwo = await chatCompletion(config, {
      messages: [
        ...turnOneMessages,
        { role: "assistant", content: turnOne.content ?? "" },
        { role: "user", content: "What is the synthetic code? Reply with only the code." }
      ],
      maxTokens: 512
    }, { fetch: fetchImpl, timeoutMs });
    noteModel(turnTwo);
    if (typeof turnTwo.content === "string" && turnTwo.content.includes("TIGER-42")) {
      pass("E", "Multi-turn conversation retained the synthetic code");
    } else {
      fail("E", new LlmError("MALFORMED_RESPONSE", "The provider did not retain the synthetic code."), "Multi-turn conversation failed: ");
    }
  } catch (error) {
    fail("E", error, "Multi-turn conversation failed: ");
  }

  // G: streaming capability.
  try {
    let streamed = "";
    let streamModel: string | null = null;
    let sawDone = false;
    for await (const event of streamChatCompletion(config, {
      messages: [{ role: "user", content: "Count from 1 to 3 in words." }],
      maxTokens: 512
    }, { fetch: fetchImpl, timeoutMs })) {
      if (event.type === "text") streamed += event.text;
      if (event.type === "done") {
        sawDone = true;
        streamModel = event.completion.model;
        noteModel(event.completion);
      }
    }
    if (sawDone && streamed.trim().length > 0) {
      pass("G", "Streaming returned text deltas and a final completion" + (streamModel ? " from " + streamModel : ""));
    } else {
      fail("G", new LlmError("MALFORMED_RESPONSE", "The stream returned no text or no completion."), "Streaming capability failed: ");
    }
  } catch (error) {
    fail("G", error, "Streaming capability failed: ");
  }

  const passed = checks.every(check => check.passed);
  log("LLM smoke result: " + (passed ? "PASS" : "FAIL") + " (configured model " + config.model +
    "; response models " + ([...responseModels].join(", ") || "none") + ")");
  return { passed, configuredModel: config.model, responseModels: [...responseModels], checks };
}

export async function main(
  args: string[] = process.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
  io: LlmSmokeIO = {}
): Promise<number> {
  const log = io.log ?? (line => console.log(line));
  const errorLog = io.error ?? (line => console.error(line));
  let config: LlmConfig | undefined;
  try {
    parseSmokeArgs(args);
    config = resolveLlmConfig(env);
  } catch (error) {
    const detail = error instanceof LlmError ? error.code + ": " + error.message : "unexpected configuration error";
    errorLog("FAIL LLM configuration: " + detail);
    return 1;
  }
  const secrets = [config.apiKey];
  const redact = (line: string) => secrets.reduce((text, secret) => text.split(secret).join("[redacted]"), line);
  log("LLM smoke target: " + config.provider + " model " + config.model + " at " + config.baseUrl);
  try {
    const report = await runLlmSmoke(config, {
      ...(io.fetch !== undefined && { fetch: io.fetch }),
      ...(io.timeoutMs !== undefined && { timeoutMs: io.timeoutMs }),
      log: line => log(redact(line))
    });
    return report.passed ? 0 : 1;
  } catch (error) {
    errorLog("FAIL " + redact(safeErrorDetail(error, secrets)));
    return 1;
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const selfPath = realpathSync(fileURLToPath(import.meta.url));
    const entryPath = realpathSync(entry);
    return process.platform === "win32"
      ? selfPath.toLowerCase() === entryPath.toLowerCase()
      : selfPath === entryPath;
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  loadEnv({ quiet: true });
  void main().then(code => {
    process.exitCode = code;
  });
}
