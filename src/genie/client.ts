import type { ApprovalResult } from "../commerce/approvals.ts";
import type { ChatEvent } from "../chat/events.ts";
import { readChatSse } from "../chat/sse.ts";
import { parseApprovalResult } from "./approvals.ts";
import { redactForDisplay } from "./display.ts";

export type ChatHttpError = { status: number; code: string; message: string };

export type ChatStreamOutcome =
  | { kind: "done" }
  | { kind: "error-event"; error: { code: string; message: string } }
  | { kind: "http-error"; error: ChatHttpError }
  | { kind: "incomplete" }
  | { kind: "aborted" }
  | { kind: "malformed"; message: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Maps a non-OK chat response to a safe, plain-text error without internal detail. */
export function chatHttpError(status: number, data: unknown): ChatHttpError {
  const error = isObject(data) && isObject(data.error) ? data.error : null;
  const code = error && typeof error.code === "string" ? error.code : "REQUEST_FAILED";
  const serverMessage = error && typeof error.message === "string" ? error.message : "";
  let message = redactForDisplay(serverMessage).slice(0, 300);
  if (status === 401) message = "Your session changed. Please sign in again.";
  else if (status === 429) {
    message = message || "You’re sending messages too quickly. Wait a moment and try again.";
  } else if (status === 403) {
    message = message || "This request could not be verified. Refresh the page and try again.";
  } else if (!message) {
    message = status >= 500
      ? "Genie is temporarily unavailable. Nothing was retried automatically."
      : "Genie could not understand that request. Check your message and try again.";
  }
  return { status, code: status === 429 ? (code === "REQUEST_FAILED" ? "RATE_LIMITED" : code) : code, message };
}

export async function streamChatMessage(input: {
  message: string;
  viewKey?: string;
  conversationId: string | null;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  onEvent: (event: ChatEvent) => void;
}): Promise<ChatStreamOutcome> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl("/api/chat", {
      method: "POST",
      headers: {
        "Accept": "text/event-stream",
        ...(input.viewKey && { "X-Twiggy-View": input.viewKey }),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(input.conversationId
        ? { message: input.message, conversationId: input.conversationId }
        : { message: input.message }),
      credentials: "same-origin",
      signal: input.signal,
      cache: "no-store"
    });
  } catch (error) {
    if (input.signal.aborted) return { kind: "aborted" };
    void error;
    return {
      kind: "http-error",
      error: { status: 0, code: "NETWORK_ERROR", message: "Could not reach Genie. Check your connection and try again." }
    };
  }
  if (!response.ok) {
    return { kind: "http-error", error: chatHttpError(response.status, await safeJson(response)) };
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.body || !contentType.toLowerCase().includes("text/event-stream")) {
    return {
      kind: "malformed",
      message: "Genie returned an unexpected response. Nothing was retried automatically."
    };
  }
  try {
    for await (const event of readChatSse(response.body, input.signal)) {
      input.onEvent(event);
      if (event.type === "done") return { kind: "done" };
      if (event.type === "error") {
        return {
          kind: "error-event",
          error: {
            code: typeof event.code === "string" ? event.code : "CHAT_ERROR",
            message: redactForDisplay(typeof event.message === "string" ? event.message : "Genie could not complete this reply.").slice(0, 400)
          }
        };
      }
    }
    return input.signal.aborted ? { kind: "aborted" } : { kind: "incomplete" };
  } catch {
    if (input.signal.aborted) return { kind: "aborted" };
    return {
      kind: "malformed",
      message: "Genie’s response was interrupted before it finished. Partial text is shown above; nothing was retried automatically."
    };
  }
}

export type ApprovalHttpOutcome =
  | { ok: true; status: number; result: ApprovalResult }
  | { ok: false; kind: "network" | "invalid"; status: number; message: string };

/** Calls an authenticated same-origin approval endpoint and validates its typed result. */
export async function postApprovalAction(input: {
  path: "/api/chat/approve" | "/api/chat/cancel";
  body: Record<string, unknown>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<ApprovalHttpOutcome> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    const timeout = AbortSignal.timeout(30000);
    const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
    response = await fetchImpl(input.path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input.body),
      credentials: "same-origin",
      cache: "no-store",
      signal
    });
  } catch {
    return {
      ok: false, kind: "network", status: 0,
      message: "The response was lost. Retry the same action to check the outcome safely."
    };
  }
  const data = await safeJson(response);
  const result = parseApprovalResult(data);
  if (!result) {
    return {
      ok: false, kind: "invalid", status: response.status,
      message: "The approval response could not be read. Retry the same action to check the outcome safely."
    };
  }
  return { ok: true, status: response.status, result };
}
