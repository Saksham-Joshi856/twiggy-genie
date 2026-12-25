import { CHAT_EVENT_TYPES, type ChatEvent, type ChatEventPayload } from "./events.ts";

export const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "private, no-store, no-transform",
  Vary: "Accept"
} as const;

/** Encodes one validated chat event as one SSE frame. */
export function formatSseEvent(event: ChatEvent): string {
  return "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n";
}

export type SseMessage = { event: string; data: string };

/**
 * Incremental SSE parser for fetch-based POST streams. It accepts fragmented
 * network chunks, CRLF line endings, comments and multiple events per chunk.
 */
export function createSseParser() {
  let buffer = "";
  let eventName = "";
  let dataLines: string[] = [];

  function processLine(line: string, messages: SseMessage[]): void {
    if (line.endsWith("\r")) line = line.slice(0, -1);
    if (line === "") {
      if (dataLines.length > 0) {
        messages.push({ event: eventName || "message", data: dataLines.join("\n") });
      }
      eventName = "";
      dataLines = [];
      return;
    }
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") eventName = value;
    else if (field === "data") dataLines.push(value);
  }

  return {
    push(chunk: string, final = false): SseMessage[] {
      buffer += chunk;
      const messages: SseMessage[] = [];
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        processLine(line, messages);
        newline = buffer.indexOf("\n");
      }
      if (final) {
        if (buffer.length > 0) {
          processLine(buffer, messages);
          buffer = "";
        }
        processLine("", messages);
      }
      return messages;
    }
  };
}

function isRecommendationList(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 20) return false;
  return value.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const rec = item as Record<string, unknown>;
    return typeof rec.dishId === "string" && rec.dishId.length <= 20 &&
      typeof rec.name === "string" && rec.name.length <= 200 &&
      typeof rec.restaurantId === "string" && rec.restaurantId.length <= 20 &&
      typeof rec.restaurantName === "string" && rec.restaurantName.length <= 200 &&
      typeof rec.city === "string" && rec.city.length <= 100 &&
      typeof rec.cuisine === "string" && rec.cuisine.length <= 100 &&
      typeof rec.rating === "number" && Number.isFinite(rec.rating) &&
      typeof rec.priceRupees === "string" && /^\d+\.\d{2}$/.test(rec.priceRupees) &&
      (rec.totalRupees === null || (typeof rec.totalRupees === "string" && /^\d+\.\d{2}$/.test(rec.totalRupees))) &&
      typeof rec.quantity === "number" && Number.isInteger(rec.quantity) && rec.quantity >= 1 && rec.quantity <= 100 &&
      (rec.kind === "veg" || rec.kind === "egg" || rec.kind === "meat") &&
      typeof rec.jainFriendly === "boolean" &&
      typeof rec.spiceLevel === "number" && Number.isInteger(rec.spiceLevel) &&
      typeof rec.etaMinutes === "number" && Number.isInteger(rec.etaMinutes) &&
      Array.isArray(rec.declaredAllergens) && rec.declaredAllergens.length <= 7 &&
      rec.declaredAllergens.every((tag) => typeof tag === "string" && tag.length <= 30);
  });
}

export function isChatEventPayload(value: unknown): value is ChatEventPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.type !== "string" || !CHAT_EVENT_TYPES.has(record.type)) return false;
  switch (record.type) {
    case "assistant_delta":
      return typeof record.text === "string";
    case "tool_started":
      return typeof record.tool === "string" && record.arguments !== null && typeof record.arguments === "object";
    case "tool_completed":
      return typeof record.tool === "string" && typeof record.summary === "string" &&
        (record.recommendations === undefined || isRecommendationList(record.recommendations));
    case "tool_failed":
      return typeof record.tool === "string" && typeof record.summary === "string";
    case "clarification_required":
      return typeof record.message === "string";
    case "assistant_completed":
      return typeof record.reply === "string";
    case "error":
      return typeof record.code === "string" && typeof record.message === "string";
    case "conversation_started":
      return typeof record.conversationId === "string";
    case "cart_updated":
      return record.cart !== null && typeof record.cart === "object";
    case "preview_ready":
      return record.preview !== null && typeof record.preview === "object";
    case "done":
      return record.result !== null && typeof record.result === "object";
    default:
      return true;
  }
}

export function parseChatSseMessage(message: SseMessage): ChatEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message.data);
  } catch {
    throw new Error("Malformed SSE event JSON.");
  }
  if (!isChatEventPayload(parsed)) throw new Error("Unsupported SSE chat event.");
  if (message.event !== parsed.type) throw new Error("SSE event name does not match its payload.");
  return parsed as ChatEvent;
}

/** Typed consumer for the authenticated fetch-based POST stream. */
export async function* readChatSse(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<ChatEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  const onAbort = () => { reader.cancel().catch(() => {}); };
  if (signal?.aborted) {
    reader.cancel().catch(() => {});
    reader.releaseLock();
    throw new DOMException("The SSE stream was aborted.", "AbortError");
  }
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        for (const message of parser.push(decoder.decode(), true)) yield parseChatSseMessage(message);
        break;
      }
      for (const message of parser.push(decoder.decode(value, { stream: true }))) {
        yield parseChatSseMessage(message);
      }
    }
    if (signal?.aborted) throw new DOMException("The SSE stream was aborted.", "AbortError");
  } finally {
    signal?.removeEventListener("abort", onAbort);
    try { reader.releaseLock(); } catch { /* cleanup */ }
  }
}
