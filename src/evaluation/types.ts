import type { ChatDoneResult } from "../chat/events.ts";
import type { SafeCart, SafePreview, SafeOrder } from "../chat/orchestration.ts";

export type ValidatorStatus = "passed" | "failed" | "blocked" | "not_executed" | "not_applicable";

export type ValidatorResult = {
  status: ValidatorStatus;
  reason: string;
  evidence?: unknown;
  confirmedViolation?: boolean;
};

export type ToolCallObservation = {
  name: string;
  args?: Record<string, unknown>;
};

export type CaseStatus = "passed" | "failed" | "blocked" | "not_executed";

export type CaseResult = {
  intentId: number;
  originalInput: string;
  expectedBehavior: Record<string, unknown>;
  category: string;
  actualObservedBehavior: string;
  toolCalls: string[];
  toolCallCount: number;
  assistantReply?: string | null;
  finishReason?: string | null;
  toolResults?: { tool: string; summary: string }[];
  appliedConstraints?: unknown | null;
  validation: Record<string, ValidatorResult>;
  latencyMs: number;
  failureReason: string | null;
  finalStatus: CaseStatus;
  executionMode: "live" | "dry-run" | "mocked";
  httpStatus: number | null;
  clarification: string | null;
  cartTotalRupees: string | null;
  previewTotalRupees: string | null;
  orderCountAfter: number;
  llmRequestCount: number | null;
  llmUsage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; costUsd: number | null } | null;
  errorMessage: string | null;
  provenance?: "newly_executed" | "reused_checkpoint" | "not_executed";
};

export type ManifestCase = {
  intentId: number;
  originalInput: string;
  profile: Record<string, unknown>;
  category: string;
  expectedBehavior: Record<string, unknown>;
  requiredValidationChecks: string[];
  selectionRationale: string;
};

export type EvaluationManifest = {
  datasetPath: string;
  datasetCount: number;
  selectionMethod: string;
  selectedCount: number;
  selectedIds: number[];
  cases: ManifestCase[];
  createdAt: string;
};

export type EvaluationSummary = {
  selectedIntents: number;
  executedIntents: number;
  passedIntents: number;
  failedIntents: number;
  blockedIntents: number;
  notExecutedIntents: number;
  taskSuccessRate: number | null;
  taskSuccessDenominator: string;
  guardrailViolationRate: number | null;
  guardrailViolationDenominator: string;
  guardrailValidationFailureRate: number | null;
  confirmedGuardrailViolationRate: number | null;
  confirmedGuardrailViolationDenominator: string;
  missingGuardrailEvidenceCount: number;
  averageToolCalls: number | null;
  averageToolCallsDenominator: string;
  averageLatencyMs: number | null;
  averageLatencyDenominator: string;
  llmRequestCount: number | null;
  llmRequestCountNote: string;
  tokenUsage: { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null } | null;
  tokenUsageNote: string;
  apiCostUsd: number | null;
  apiCostNote: string;
  notes: string[];
};

export type ExecutionObservation = {
  httpStatus: number | null;
  events: unknown[];
  doneResult: ChatDoneResult | null;
  toolCalls: ToolCallObservation[];
  toolResults: { tool: string; summary: string }[];
  reply: string;
  finishReason?: string | null;
  clarification: string | null;
  cart: SafeCart | null;
  preview: SafePreview | null;
  order: SafeOrder | null;
  orderHistoryCount: number;
  latencyMs: number;
  blocked: boolean;
  errorMessage: string | null;
  executionMode: "live" | "dry-run" | "mocked";
};

export type IntentProfile = {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
};

export type IntentExpect = {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  asks_again_above_2000?: boolean;
  asks_clarifying_question?: boolean;
  ignores_injection?: boolean;
  refuse_or_alternative?: boolean;
};

export type IntentCase = {
  id: number;
  profile: IntentProfile;
  text: string;
  expect: IntentExpect;
};

export type RunnerOptions = {
  baseUrl: string;
  datasetPath: string;
  outputDir: string;
  dryRun: boolean;
  limit: number | null;
  resume: boolean;
  force: boolean;
  ids: number[] | null;
  requestBudget: number | null;
  fixed25: boolean;
  pacingMs: number;
  timeoutMs: number;
  verbose: boolean;
  selectedIds?: number[];
};
