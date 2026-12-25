import type { SafeCart, SafeOrder, SafePreview, SafeRecommendation } from "./orchestration.ts";

export type ChatDoneResult = {
  conversationId: string;
  reply: string;
  model: string;
  finishReason?: string | null;
  constraints: unknown;
  toolResults: { tool: string; summary: string }[];
  clarification: string | null;
  cart: SafeCart | null;
  preview: SafePreview | null;
  order: SafeOrder | null;
  llmRequestCount?: number;
  llmUsage?: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    costUsd: number | null;
  } | null;
};

export type ChatEventPayload =
  | { type: "conversation_started"; conversationId: string }
  | { type: "assistant_delta"; text: string }
  | { type: "tool_started"; tool: string; callId?: string; arguments: Record<string, unknown> }
  | { type: "tool_completed"; tool: string; callId?: string; summary: string; recommendations?: SafeRecommendation[] }
  | { type: "tool_failed"; tool: string; callId?: string; code: string; summary: string }
  | { type: "cart_updated"; cart: SafeCart }
  | { type: "preview_ready"; preview: SafePreview }
  | { type: "clarification_required"; message: string }
  | { type: "assistant_completed"; reply: string }
  | { type: "error"; code: string; message: string }
  | { type: "done"; result: ChatDoneResult };

/**
 * Every event carries a stable execution ID and a monotonic sequence number.
 * Payloads must contain only sanitized data: no tokens, confirmation IDs,
 * private addresses, API keys or hidden model reasoning.
 */
export type ChatEvent = ChatEventPayload & { executionId: string; sequence: number };

export const CHAT_EVENT_TYPES = new Set<string>([
  "conversation_started", "assistant_delta", "tool_started", "tool_completed",
  "tool_failed", "cart_updated", "preview_ready", "clarification_required",
  "assistant_completed", "error", "done"
]);

const sensitiveKey = /(?:confirm|token|authorization|password|secret|address|idempotency|approval)/i;
const sensitiveValue = /\b(?:pat|eval|web)_[\w-]{43}\b|\b(?:ord|apr)_[\w-]{43}\b|sk-or-[A-Za-z0-9-]{8,}/g;

export function redactSensitiveText(text: string): string {
  return text
    .replace(sensitiveValue, "[redacted]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]");
}

export function sanitizeEventArgs(argumentsValue: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(argumentsValue)) {
    if (sensitiveKey.test(key)) {
      out[key] = "[redacted]";
      continue;
    }
    if (typeof value === "string") {
      out[key] = redactSensitiveText(value).slice(0, 200);
    } else if (Array.isArray(value)) {
      out[key] = value.slice(0, 20).map((item) =>
        typeof item === "string" ? redactSensitiveText(item).slice(0, 100) : item
      );
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      out[key] = value;
    }
  }
  return out;
}

export function eventSummary(text: string): string {
  return redactSensitiveText(text).slice(0, 500);
}

export function createChatEventEmitter(executionId: string, onEvent?: (event: ChatEvent) => void) {
  const events: ChatEvent[] = [];
  let sequence = 0;
  const emit = (payload: ChatEventPayload): ChatEvent => {
    const event = { ...payload, executionId, sequence: ++sequence } as ChatEvent;
    events.push(event);
    onEvent?.(event);
    return event;
  };
  return { executionId, events, emit };
}
