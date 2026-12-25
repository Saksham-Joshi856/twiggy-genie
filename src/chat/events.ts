import type { SafePreview } from "./orchestration.ts";

/**
 * Minimal internal event contract for the future Phase 4.5 streaming UI.
 * Events must contain only sanitized data: no tokens, confirmation IDs,
 * private addresses, API keys or hidden model reasoning.
 */
export type ChatEvent =
  | { type: "tool_started"; tool: string; arguments: Record<string, unknown> }
  | { type: "tool_completed"; tool: string; summary: string }
  | { type: "tool_failed"; tool: string; code: string; summary: string }
  | { type: "assistant_completed"; reply: string }
  | { type: "clarification_required"; message: string }
  | { type: "preview_ready"; preview: SafePreview };

const sensitiveKey = /(?:confirm|token|authorization|password|secret|address|idempotency|approval)/i;
const sensitiveValue = /\b(?:pat|eval|web)_[\w-]{43}\b|\bord_[\w-]{43}\b|sk-or-[A-Za-z0-9-]{8,}/g;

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
