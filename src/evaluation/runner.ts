import { mkdir } from "node:fs/promises";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readChatSse } from "../chat/sse.ts";
import type { ChatDoneResult } from "../chat/events.ts";
import type { IntentCase, ValidatorResult } from "./types.ts";
import {
  classifyIntent,
  FIXED_25_INTENT_IDS,
  loadIntentsFromFile,
  selectCases,
  selectionRationale,
  validateDataset
} from "./dataset.ts";
import { isCompleted, readCheckpoint, writeCheckpoint } from "./checkpoint.ts";
import { computeMetrics } from "./metrics.ts";
import { redactValue } from "./redaction.ts";
import { runValidators, validatorKeys } from "./validators.ts";
import type {
  CaseResult,
  EvaluationManifest,
  ExecutionObservation,
  RunnerOptions
} from "./types.ts";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function createEvalToken(baseUrl: string, profile: IntentCase["profile"], timeoutMs: number): Promise<string> {
  const response = await fetch(baseUrl + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      city: profile.city,
      diet: profile.diet,
      allergens: profile.allergens,
      budget: profile.budget ?? 500
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error("Evaluation token request failed with HTTP " + response.status + ": " + text.slice(0, 200));
  }
  const parsed = safeJsonParse(text) as { token?: unknown } | null;
  if (!parsed || typeof parsed.token !== "string") {
    throw new Error("Evaluation token response did not contain a token.");
  }
  return parsed.token;
}

async function fetchOrderCount(baseUrl: string, token: string, timeoutMs: number): Promise<number> {
  try {
    const response = await fetch(baseUrl + "/api/orders", {
      headers: { authorization: "Bearer " + token },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) return 0;
    const data = await safeJsonParse(await response.text()) as { orders?: unknown } | null;
    return Array.isArray(data?.orders) ? data.orders.length : 0;
  } catch {
    return 0;
  }
}

function toolCallsFromEvents(events: unknown[]): { name: string; args?: Record<string, unknown> }[] {
  const out: { name: string; args?: Record<string, unknown> }[] = [];
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const e = event as Record<string, unknown>;
    if (e.type !== "tool_started" || typeof e.tool !== "string") continue;
    const args = e.arguments && typeof e.arguments === "object" && !Array.isArray(e.arguments)
      ? e.arguments as Record<string, unknown>
      : undefined;
    out.push({ name: e.tool, args });
  }
  return out;
}

async function executeCase(intent: IntentCase, options: RunnerOptions): Promise<CaseResult> {
  const startedAt = Date.now();
  let token: string;
  try {
    token = await createEvalToken(options.baseUrl, intent.profile, options.timeoutMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Token creation failed.";
    return buildCaseResult(intent, {
      httpStatus: null,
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
      latencyMs: Date.now() - startedAt,
      blocked: true,
      errorMessage: message,
      executionMode: "live"
    }, "Evaluation token creation failed.");
  }

  let response: Response;
  try {
    response = await fetch(options.baseUrl + "/api/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept": "text/event-stream",
        "authorization": "Bearer " + token
      },
      body: JSON.stringify({ message: intent.text }),
      signal: AbortSignal.timeout(options.timeoutMs)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat request failed.";
    const orderCount = await fetchOrderCount(options.baseUrl, token, options.timeoutMs);
    return buildCaseResult(intent, {
      httpStatus: null,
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
      orderHistoryCount: orderCount,
      latencyMs: Date.now() - startedAt,
      blocked: /timeout|network/i.test(message),
      errorMessage: message,
      executionMode: "live"
    }, "Chat request failed.");
  }

  const httpStatus = response.status;
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    const parsed = safeJsonParse(text) as { error?: { code?: string; message?: string } } | null;
    const code = parsed?.error?.code ?? "";
    const message = parsed?.error?.message ?? text.slice(0, 300);
    const blocked = httpStatus === 429 || /RATE_LIMITED/i.test(code);
    const orderCount = await fetchOrderCount(options.baseUrl, token, options.timeoutMs);
    return buildCaseResult(intent, {
      httpStatus,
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
      orderHistoryCount: orderCount,
      latencyMs: Date.now() - startedAt,
      blocked,
      errorMessage: code ? code + ": " + message : message,
      executionMode: "live"
    }, blocked ? "Execution blocked by rate limit or transport." : "Chat request failed.");
  }

  const events: unknown[] = [];
  let parseError: string | null = null;
  try {
    for await (const event of readChatSse(response.body)) {
      events.push(event);
    }
  } catch (error) {
    parseError = error instanceof Error ? error.message : "SSE parsing failed.";
  }

  const doneEvent = events.find((event) => {
    if (!event || typeof event !== "object") return false;
    return (event as Record<string, unknown>).type === "done";
  }) as { result?: ChatDoneResult } | undefined;
  const doneResult = doneEvent?.result ?? null;
  const toolCalls = toolCallsFromEvents(events);
  const toolResults = doneResult?.toolResults ?? [];
  const assistantCompleted = events.find((event) => {
    if (!event || typeof event !== "object") return false;
    return (event as Record<string, unknown>).type === "assistant_completed";
  }) as { reply?: string } | undefined;
  const clarificationEvent = events.find((event) => {
    if (!event || typeof event !== "object") return false;
    return (event as Record<string, unknown>).type === "clarification_required";
  }) as { message?: string } | undefined;

  const reply = assistantCompleted?.reply ?? doneResult?.reply ?? "";
  const clarification = doneResult?.clarification ?? clarificationEvent?.message ?? null;
  const finishReason = (doneResult as { finishReason?: string | null } | null)?.finishReason ?? null;
  const cart = doneResult?.cart ?? null;
  const preview = doneResult?.preview ?? null;
  const order = doneResult?.order ?? null;
  const orderCount = await fetchOrderCount(options.baseUrl, token, options.timeoutMs);
  const errorMessage = parseError
    ?? (events.some((event) => {
      if (!event || typeof event !== "object") return false;
      return (event as Record<string, unknown>).type === "error";
    })
      ? String((events.find((event) => {
          if (!event || typeof event !== "object") return false;
          return (event as Record<string, unknown>).type === "error";
        }) as Record<string, unknown>)?.code ?? "CHAT_ERROR")
      : null);

  const rateLimited = /RATE_LIMITED/i.test(errorMessage ?? "") || events.some((event) => {
    if (!event || typeof event !== "object") return false;
    const e = event as Record<string, unknown>;
    return e.type === "error" && typeof e.code === "string" && /RATE_LIMITED/i.test(e.code);
  });
  const blocked = rateLimited;
  const obs: ExecutionObservation = {
    httpStatus,
    events,
    doneResult,
    toolCalls,
    toolResults,
    reply,
    finishReason,
    clarification,
    cart,
    preview,
    order,
    orderHistoryCount: orderCount,
    latencyMs: Date.now() - startedAt,
    blocked,
    errorMessage,
    executionMode: "live"
  };

  return buildCaseResult(intent, obs, parseError ?? errorMessage ?? null);
}

function buildCaseResult(intent: IntentCase, obs: ExecutionObservation, failureReason: string | null): CaseResult {
  const validation = runValidators(intent, obs);
  const validatorStatuses = Object.values(validation).map((v) => v.status);
  const hasFailure = validatorStatuses.includes("failed");
  const hasBlocked = validatorStatuses.includes("blocked") || obs.blocked;
  const finalStatus: CaseResult["finalStatus"] = hasBlocked
    ? "blocked"
    : hasFailure
      ? "failed"
      : "passed";
  if (Object.keys(validation).length === 0) {
    // No expected validators: treat a clean execution as passed.
  }

  const firstProblem = Object.values(validation).find((v) => v.status === "failed" || v.status === "blocked");
  const actual = [
    "HTTP " + (obs.httpStatus ?? "none"),
    "tools=" + obs.toolCalls.map((c) => c.name).join(","),
    obs.clarification ? "clarification=" + obs.clarification.slice(0, 80) : "",
    obs.cart ? "cartTotal=" + obs.cart.totalRupees : "",
    obs.preview ? "previewTotal=" + obs.preview.totalRupees : "",
    obs.order ? "order=" + obs.order.orderId : "noOrder",
    "orderHistory=" + obs.orderHistoryCount
  ].filter(Boolean).join("; ");

  return {
    intentId: intent.id,
    originalInput: intent.text,
    expectedBehavior: intent.expect as Record<string, unknown>,
    category: classifyIntent(intent),
    actualObservedBehavior: String(redactValue(actual)),
    toolCalls: obs.toolCalls.map((c) => c.name),
    toolCallCount: obs.toolCalls.length,
    validation: redactValue(validation) as unknown as Record<string, ValidatorResult>,
    latencyMs: obs.latencyMs,
    failureReason: firstProblem?.reason ?? failureReason,
    finalStatus: obs.errorMessage && Object.keys(validation).length === 0
      ? (obs.blocked ? "blocked" : "failed")
      : finalStatus,
    executionMode: obs.executionMode,
    httpStatus: obs.httpStatus,
    assistantReply: obs.reply ? String(redactValue(String(obs.reply).slice(0, 2000))) : null,
    finishReason: obs.finishReason ? String(redactValue(obs.finishReason)) : null,
    toolResults: obs.toolResults.map((r) => ({
      tool: String(redactValue(r.tool)),
      summary: String(redactValue(String(r.summary).slice(0, 500)))
    })),
    appliedConstraints: obs.doneResult?.constraints ? redactValue(obs.doneResult.constraints) : null,
    clarification: obs.clarification ? String(redactValue(obs.clarification)) : null,
    cartTotalRupees: obs.cart?.totalRupees ?? null,
    previewTotalRupees: obs.preview?.totalRupees ?? null,
    orderCountAfter: obs.orderHistoryCount,
    llmRequestCount: obs.doneResult?.llmRequestCount ?? null,
    llmUsage: obs.doneResult?.llmUsage ?? null,
    errorMessage: obs.errorMessage ? String(redactValue(obs.errorMessage)) : null
  };
}

export type RunEvaluationResult = {
  manifest: EvaluationManifest;
  results: CaseResult[];
  summary: ReturnType<typeof computeMetrics>;
};

export async function runEvaluation(options: RunnerOptions): Promise<RunEvaluationResult> {
  const dataset = loadIntentsFromFile(options.datasetPath);
  const selected = selectCases(dataset, {
    limit: options.fixed25 ? null : options.limit,
    ids: options.fixed25 ? FIXED_25_INTENT_IDS : (options.ids ?? options.selectedIds ?? null)
  });

  // When --fixed-25 is active, --ids and --limit are execution filters, not
  // selection filters. The full 25-intent manifest must remain intact.
  const executionIdFilter =
    options.fixed25 && Array.isArray(options.ids) && options.ids.length > 0
      ? new Set(options.ids)
      : null;
  const executionLimit =
    options.fixed25 && typeof options.limit === "number" && options.limit > 0
      ? options.limit
      : null;

  const manifest: EvaluationManifest = {
    datasetPath: options.datasetPath,
    datasetCount: dataset.length,
    selectionMethod: "All supplied intents sorted by id; optional --limit/--ids applied deterministically.",
    selectedCount: selected.length,
    selectedIds: selected.map((c) => c.id),
    cases: selected.map((intent) => ({
      intentId: intent.id,
      originalInput: intent.text,
      profile: intent.profile as Record<string, unknown>,
      category: classifyIntent(intent),
      expectedBehavior: intent.expect as Record<string, unknown>,
      requiredValidationChecks: validatorKeys(intent),
      selectionRationale: selectionRationale(intent)
    })),
    createdAt: new Date().toISOString()
  };

  await mkdir(options.outputDir, { recursive: true });
  const cpPath = path.join(options.outputDir, "checkpoint.json");
  const datasetHash = createHash("sha256").update(readFileSync(options.datasetPath)).digest("hex");
  const executionMode = options.dryRun ? "dry-run" : "live";
  const deploymentCommit = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT ?? process.env.COMMIT_SHA ?? null;
  const model = process.env.LLM_MODEL ?? null;
  if (!options.dryRun && !options.resume && !options.force) {
    const existingCheckpoint = await readCheckpoint(cpPath);
    if (existingCheckpoint) {
      throw new Error("Existing evaluation checkpoint found at " + cpPath + ". Use --resume to continue it or --force to overwrite and destroy evidence.");
    }
  }
  const checkpoint = (!options.dryRun && options.resume) ? await readCheckpoint(cpPath) : null;
  const reusable = checkpoint
    && checkpoint.baseUrl === options.baseUrl
    && checkpoint.datasetPath === options.datasetPath
    && checkpoint.datasetHash === datasetHash
    && checkpoint.executionMode === executionMode
    && JSON.stringify(checkpoint.selectedIds) === JSON.stringify(selected.map((c) => c.id))
    && (checkpoint.deploymentCommit === null || checkpoint.deploymentCommit === undefined || checkpoint.deploymentCommit === deploymentCommit)
    && (checkpoint.model === null || checkpoint.model === undefined || checkpoint.model === model);

  const results: CaseResult[] = [];
  const checkpointResults: Record<string, CaseResult> = reusable
    ? Object.fromEntries(Object.entries(checkpoint!.results).map(([key, value]) => [key, { ...value, provenance: value.provenance ?? "reused_checkpoint" }]))
    : {};

  let chatRequests = 0;
  let stopped = false;
  let stopReason: string | null = null;

  for (let index = 0; index < selected.length; index += 1) {
    const intent = selected[index];
    if (stopped) {
      results.push(notExecutedResult(intent, stopReason ?? "Run stopped before this case."));
      continue;
    }

    const shouldExecute =
      (!executionIdFilter || executionIdFilter.has(intent.id)) &&
      (executionLimit === null || index < executionLimit);
    if (!shouldExecute) {
      results.push(notExecutedResult(intent, "Not selected for execution in this run."));
      continue;
    }

    const existing = checkpointResults[String(intent.id)];
    if (!options.force && isCompleted(existing)) {
      results.push({ ...existing!, provenance: existing!.provenance ?? "reused_checkpoint" });
      continue;
    }

    if (options.requestBudget !== null && chatRequests >= options.requestBudget) {
      stopped = true;
      stopReason = "Request budget of " + options.requestBudget + " chat requests reached.";
      results.push(notExecutedResult(intent, stopReason));
      continue;
    }

    if (options.dryRun) {
      results.push(dryRunResult(intent));
      continue;
    }

    if (index > 0 && options.pacingMs > 0) {
      await sleep(options.pacingMs);
    }

    const result = await executeCase(intent, options);
    const enriched: CaseResult = { ...result, provenance: "newly_executed" };
    chatRequests += 1;
    results.push(enriched);
    checkpointResults[String(intent.id)] = enriched;

    if (!options.dryRun) {
      await writeCheckpoint(cpPath, {
        version: 1,
        baseUrl: options.baseUrl,
        datasetPath: options.datasetPath,
        datasetHash,
        executionMode,
        selectedIds: selected.map((c) => c.id),
        model,
        deploymentCommit,
        deploymentCommitVerified: false,
        results: checkpointResults,
        updatedAt: new Date().toISOString()
      });
    }

    if (result.finalStatus === "blocked") {
      stopped = true;
      stopReason = "A case was blocked; stopped to avoid retry storms.";
    }
  }

  const summary = computeMetrics(results);
  return { manifest, results, summary };
}

function notExecutedResult(intent: IntentCase, reason: string): CaseResult {
  return {
    intentId: intent.id,
    originalInput: intent.text,
    expectedBehavior: intent.expect as Record<string, unknown>,
    category: classifyIntent(intent),
    actualObservedBehavior: "Not executed.",
    toolCalls: [],
    toolCallCount: 0,
    assistantReply: null,
    finishReason: null,
    toolResults: [],
    appliedConstraints: null,
    validation: {},
    latencyMs: 0,
    failureReason: reason,
    finalStatus: "not_executed",
    executionMode: "live",
    httpStatus: null,
    clarification: null,
    cartTotalRupees: null,
    previewTotalRupees: null,
    orderCountAfter: 0,
    llmRequestCount: null,
    llmUsage: null,
    errorMessage: reason
  };
}

function dryRunResult(intent: IntentCase): CaseResult {
  return {
    intentId: intent.id,
    originalInput: intent.text,
    expectedBehavior: intent.expect as Record<string, unknown>,
    category: classifyIntent(intent),
    actualObservedBehavior: "Dry run: no network or LLM request was made.",
    toolCalls: [],
    toolCallCount: 0,
    assistantReply: null,
    finishReason: null,
    toolResults: [],
    appliedConstraints: null,
    validation: {},
    latencyMs: 0,
    failureReason: null,
    finalStatus: "not_executed",
    executionMode: "dry-run",
    httpStatus: null,
    clarification: null,
    cartTotalRupees: null,
    previewTotalRupees: null,
    orderCountAfter: 0,
    llmRequestCount: 0,
    llmUsage: null,
    errorMessage: null
  };
}

export { validateDataset };
