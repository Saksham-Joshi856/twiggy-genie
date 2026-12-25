import type { ApprovalResult, ApprovalTrackedOrder } from "../commerce/approvals.ts";
import type { ChatEvent, ChatEventPayload } from "../chat/events.ts";
import type { SafeCart, SafeOrder, SafePreview, SafeRecommendation } from "../chat/orchestration.ts";
import {
  emptyApprovalUiState,
  type ApprovalAction,
  type ApprovalUiState
} from "./approvals.ts";
import {
  normalizeConstraints,
  redactForDisplay,
  safeToolArgs,
  type DisplayArg,
  type EffectiveConstraints
} from "./display.ts";

export const CART_POLL_INTERVAL_MS = 5000;
export const MAX_CHAT_MESSAGE_CHARS = 2000;

export type TurnStatus = "streaming" | "complete" | "stopped" | "failed";

export type ToolActivity = {
  key: string;
  tool: string;
  callId: string | null;
  args: DisplayArg[];
  status: "pending" | "completed" | "failed";
  summary: string;
  code: string | null;
  recommendations: SafeRecommendation[];
};

export type ChatTurn = {
  id: string;
  userText: string;
  draftText: string;
  completedReply: string | null;
  finalReply: string | null;
  status: TurnStatus;
  executionId: string | null;
  lastSequence: number;
  tools: ToolActivity[];
  cart: SafeCart | null;
  preview: SafePreview | null;
  order: SafeOrder | null;
  constraints: EffectiveConstraints | null;
  clarification: string | null;
  error: { code: string; message: string } | null;
  stopped: boolean;
  approval: ApprovalUiState;
};

export type CancellationUiState = {
  orderId: string;
  conversationId: string;
  pending: boolean;
  lastAction: "request" | "approve";
  result: ApprovalResult | null;
  networkError: { code: string; message: string } | null;
};

export type GenieState = {
  conversationId: string | null;
  turns: ChatTurn[];
  cancellation: CancellationUiState | null;
};

export function initialGenieState(): GenieState {
  return { conversationId: null, turns: [], cancellation: null };
}

export function canSubmitChat(input: {
  signedIn: boolean;
  expired: boolean;
  streaming: boolean;
  text: string;
}): boolean {
  const text = input.text.trim();
  return input.signedIn && !input.expired && !input.streaming &&
    text.length > 0 && text.length <= MAX_CHAT_MESSAGE_CHARS;
}

export function conversationRequestBody(message: string, conversationId: string | null): Record<string, string> {
  const body: Record<string, string> = { message: message.trim() };
  if (conversationId) body.conversationId = conversationId;
  return body;
}

export function beginTurn(state: GenieState, userText: string, id: string): GenieState {
  const turn: ChatTurn = {
    id,
    userText: userText.trim(),
    draftText: "",
    completedReply: null,
    finalReply: null,
    status: "streaming",
    executionId: null,
    lastSequence: 0,
    tools: [],
    cart: null,
    preview: null,
    order: null,
    constraints: null,
    clarification: null,
    error: null,
    stopped: false,
    approval: emptyApprovalUiState()
  };
  return { ...state, turns: [...state.turns, turn] };
}

export function resetConversation(): GenieState {
  return initialGenieState();
}

function updateTurn(state: GenieState, turnId: string, update: (turn: ChatTurn) => ChatTurn): GenieState {
  return {
    ...state,
    turns: state.turns.map((turn) => turn.id === turnId ? update(turn) : turn)
  };
}

const isObj = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function guardPreview(value: unknown): SafePreview | null {
  if (!isObj(value)) return null;
  if (typeof value.readyForApproval !== "boolean") return null;
  if (!(value.problem === null || (isObj(value.problem) && typeof value.problem.code === "string" &&
      typeof value.problem.reason === "string"))) return null;
  if (typeof value.cartVersion !== "number" || !isObj(value.restaurant) ||
      typeof value.restaurant.restaurantId !== "string" || typeof value.restaurant.name !== "string") return null;
  if (!Array.isArray(value.items)) return null;
  for (const item of value.items) {
    if (!isObj(item) || typeof item.dishId !== "string" || typeof item.name !== "string" ||
        typeof item.quantity !== "number" || typeof item.unitRupees !== "string" ||
        typeof item.lineRupees !== "string") return null;
  }
  if (typeof value.totalRupees !== "string" || typeof value.etaMinutes !== "number") return null;
  if (value.confirmationsNeeded !== 1 && value.confirmationsNeeded !== 2) return null;
  if (typeof value.expiresAt !== "string") return null;
  const reference = typeof value.approvalReference === "string" && /^apr_[\w-]{43}$/.test(value.approvalReference)
    ? value.approvalReference : null;
  if (value.approvalReference !== null && value.approvalReference !== undefined && !reference) return null;
  const stage = typeof value.approvalStage === "string" ? value.approvalStage : null;
  return {
    readyForApproval: value.readyForApproval,
    problem: value.problem === null ? null : {
      code: value.problem.code as string,
      reason: value.problem.reason as string
    },
    cartVersion: value.cartVersion,
    restaurant: { restaurantId: value.restaurant.restaurantId, name: value.restaurant.name },
    items: value.items.map((item) => {
      const row = item as Record<string, unknown>;
      return {
        dishId: row.dishId as string, name: row.name as string, quantity: row.quantity as number,
        unitRupees: row.unitRupees as string, lineRupees: row.lineRupees as string
      };
    }),
    totalRupees: value.totalRupees,
    etaMinutes: value.etaMinutes,
    confirmationsNeeded: value.confirmationsNeeded,
    expiresAt: value.expiresAt,
    approvalReference: reference,
    approvalStage: stage as SafePreview["approvalStage"]
  };
}

function guardCart(value: unknown): SafeCart | null {
  if (!isObj(value) || typeof value.version !== "number" || typeof value.empty !== "boolean") return null;
  if (!(value.restaurant === null || (isObj(value.restaurant) && typeof value.restaurant.name === "string" &&
      typeof value.restaurant.restaurantId === "string"))) return null;
  if (!Array.isArray(value.items) || typeof value.itemCount !== "number" ||
      typeof value.totalRupees !== "string" || typeof value.budgetRupees !== "string" ||
      typeof value.remainingRupees !== "string" || typeof value.diet !== "string" ||
      !Array.isArray(value.excludedAllergens)) return null;
  if (!(value.etaMinutes === null || typeof value.etaMinutes === "number")) return null;
  if (!(value.confirmationsNeeded === null || value.confirmationsNeeded === 1 || value.confirmationsNeeded === 2)) return null;
  if (!(value.problem === null || (isObj(value.problem) && typeof value.problem.code === "string" &&
      typeof value.problem.reason === "string"))) return null;
  for (const item of value.items) {
    if (!isObj(item) || typeof item.dishId !== "string" || typeof item.name !== "string" ||
        typeof item.quantity !== "number" || typeof item.unitRupees !== "string" ||
        typeof item.lineRupees !== "string") return null;
  }
  return {
    version: value.version,
    empty: value.empty,
    restaurant: value.restaurant === null ? null : {
      restaurantId: value.restaurant.restaurantId as string, name: value.restaurant.name as string
    },
    items: value.items.map((item) => {
      const row = item as Record<string, unknown>;
      return {
        dishId: row.dishId as string, name: row.name as string, quantity: row.quantity as number,
        unitRupees: row.unitRupees as string, lineRupees: row.lineRupees as string
      };
    }),
    itemCount: value.itemCount,
    totalRupees: value.totalRupees,
    budgetRupees: value.budgetRupees,
    remainingRupees: value.remainingRupees,
    etaMinutes: value.etaMinutes as number | null,
    confirmationsNeeded: value.confirmationsNeeded as 1 | 2 | null,
    diet: value.diet,
    excludedAllergens: value.excludedAllergens.filter((tag): tag is string => typeof tag === "string"),
    problem: value.problem === null ? null : {
      code: (value.problem as Record<string, unknown>).code as string,
      reason: (value.problem as Record<string, unknown>).reason as string,
      ...(typeof (value.problem as Record<string, unknown>).dishId === "string"
        ? { dishId: (value.problem as Record<string, unknown>).dishId as string } : {})
    }
  };
}

function guardOrder(value: unknown): SafeOrder | null {
  if (!isObj(value) || typeof value.orderId !== "string" || typeof value.status !== "string") return null;
  if (!(value.estimatedDeliveryAt === null || typeof value.estimatedDeliveryAt === "string")) return null;
  if (!isObj(value.restaurant) || typeof value.restaurant.restaurantId !== "string" ||
      typeof value.restaurant.name !== "string") return null;
  if (!Array.isArray(value.items) || !Array.isArray(value.timeline)) return null;
  if (typeof value.totalRupees !== "string" || typeof value.etaMinutes !== "number" ||
      typeof value.placedAt !== "string" || typeof value.canCancel !== "boolean") return null;
  if (!value.items.every((item) => isObj(item) && typeof item.dishId === "string" && typeof item.name === "string" &&
      typeof item.quantity === "number" && typeof item.unitRupees === "string" && typeof item.lineRupees === "string")) {
    return null;
  }
  if (!value.timeline.every((step) => isObj(step) && typeof step.status === "string" &&
      (step.at === null || typeof step.at === "string"))) return null;
  return value as unknown as SafeOrder;
}

function guardRecommendations(value: unknown): SafeRecommendation[] {
  if (!Array.isArray(value)) return [];
  const out: SafeRecommendation[] = [];
  for (const item of value.slice(0, 20)) {
    if (!isObj(item)) continue;
    if (typeof item.dishId !== "string" || typeof item.name !== "string" ||
        typeof item.restaurantId !== "string" || typeof item.restaurantName !== "string" ||
        typeof item.city !== "string" || typeof item.cuisine !== "string" ||
        typeof item.rating !== "number" || typeof item.priceRupees !== "string" ||
        !(item.totalRupees === null || typeof item.totalRupees === "string") ||
        typeof item.quantity !== "number" ||
        (item.kind !== "veg" && item.kind !== "egg" && item.kind !== "meat") ||
        typeof item.jainFriendly !== "boolean" || typeof item.spiceLevel !== "number" ||
        typeof item.etaMinutes !== "number" || !Array.isArray(item.declaredAllergens)) continue;
    out.push({
      dishId: item.dishId, name: item.name, restaurantId: item.restaurantId,
      restaurantName: item.restaurantName, city: item.city, cuisine: item.cuisine,
      rating: item.rating, priceRupees: item.priceRupees,
      totalRupees: item.totalRupees as string | null, quantity: item.quantity,
      kind: item.kind, jainFriendly: item.jainFriendly, spiceLevel: item.spiceLevel,
      etaMinutes: item.etaMinutes,
      declaredAllergens: item.declaredAllergens.filter((tag): tag is string => typeof tag === "string")
    });
  }
  return out;
}

function guardDoneResult(value: unknown): {
  conversationId?: string;
  reply?: string;
  constraints?: unknown;
  clarification?: string | null;
  cart?: unknown;
  preview?: unknown;
  order?: unknown;
} | null {
  if (!isObj(value)) return null;
  const result: {
    conversationId?: string; reply?: string; constraints?: unknown; clarification?: string | null;
    cart?: unknown; preview?: unknown; order?: unknown;
  } = {};
  if (typeof value.conversationId === "string") result.conversationId = value.conversationId;
  if (typeof value.reply === "string") result.reply = value.reply;
  if ("constraints" in value) result.constraints = value.constraints;
  if (value.clarification === null || typeof value.clarification === "string") result.clarification = value.clarification;
  result.cart = value.cart;
  result.preview = value.preview;
  result.order = value.order;
  return result;
}

type EventOf<T extends ChatEventPayload["type"]> = Extract<ChatEventPayload, { type: T }>;

function applyEventToTurn(state: GenieState, turn: ChatTurn, event: ChatEvent): { turn: ChatTurn; state: GenieState } {
  const base = { ...turn, lastSequence: event.sequence, executionId: event.executionId };
  switch (event.type as ChatEventPayload["type"]) {
    case "conversation_started": {
      const payload = event as EventOf<"conversation_started">;
      const next = state.conversationId === null ? { ...state, conversationId: payload.conversationId } : state;
      return { turn: base, state: next };
    }
    case "tool_started": {
      const payload = event as EventOf<"tool_started">;
      const callId = payload.callId ?? null;
      const key = event.executionId + ":" + (callId ?? payload.tool + ":" + turn.tools.length);
      const args = safeToolArgs(payload.tool, payload.arguments ?? {});
      const existing = turn.tools.find((tool) => callId && tool.callId === callId);
      const tools = existing
        ? turn.tools.map((tool) => tool.key === existing.key ? { ...tool, args, status: "pending" as const } : tool)
        : [...turn.tools, {
          key, tool: payload.tool, callId, args, status: "pending" as const,
          summary: "", code: null, recommendations: []
        }];
      return { turn: { ...base, tools }, state };
    }
    case "tool_completed": {
      const payload = event as EventOf<"tool_completed">;
      const callId = payload.callId ?? null;
      const target = (callId && turn.tools.find((tool) => tool.callId === callId)) ||
        [...turn.tools].reverse().find((tool) => tool.tool === payload.tool && tool.status === "pending") ||
        [...turn.tools].reverse().find((tool) => tool.tool === payload.tool);
      const recommendations = guardRecommendations(payload.recommendations);
      let tools: ToolActivity[];
      if (target) {
        tools = turn.tools.map((tool) => tool.key === target.key ? {
          ...tool,
          status: "completed" as const,
          summary: redactForDisplay(payload.summary ?? ""),
          code: null,
          recommendations: recommendations.length > 0 ? recommendations : tool.recommendations
        } : tool);
      } else {
        tools = [...turn.tools, {
          key: event.executionId + ":" + (callId ?? payload.tool + ":" + turn.tools.length),
          tool: payload.tool, callId, args: [], status: "completed" as const,
          summary: redactForDisplay(payload.summary ?? ""), code: null, recommendations
        }];
      }
      return { turn: { ...base, tools }, state };
    }
    case "tool_failed": {
      const payload = event as EventOf<"tool_failed">;
      const callId = payload.callId ?? null;
      const target = (callId && turn.tools.find((tool) => tool.callId === callId)) ||
        [...turn.tools].reverse().find((tool) => tool.tool === payload.tool && tool.status === "pending") ||
        [...turn.tools].reverse().find((tool) => tool.tool === payload.tool);
      let tools: ToolActivity[];
      if (target) {
        tools = turn.tools.map((tool) => tool.key === target.key ? {
          ...tool, status: "failed" as const,
          summary: redactForDisplay(payload.summary ?? ""),
          code: typeof payload.code === "string" ? payload.code : null
        } : tool);
      } else {
        tools = [...turn.tools, {
          key: event.executionId + ":" + (callId ?? payload.tool + ":" + turn.tools.length),
          tool: payload.tool, callId, args: [], status: "failed" as const,
          summary: redactForDisplay(payload.summary ?? ""),
          code: typeof payload.code === "string" ? payload.code : null,
          recommendations: []
        }];
      }
      return { turn: { ...base, tools }, state };
    }
    case "assistant_delta": {
      const payload = event as EventOf<"assistant_delta">;
      const text = typeof payload.text === "string" ? payload.text : "";
      return { turn: { ...base, draftText: (turn.draftText + text).slice(0, 20000) }, state };
    }
    case "assistant_completed": {
      const payload = event as EventOf<"assistant_completed">;
      return {
        turn: { ...base, completedReply: typeof payload.reply === "string" ? payload.reply : turn.completedReply },
        state
      };
    }
    case "cart_updated": {
      const payload = event as EventOf<"cart_updated">;
      const cart = guardCart(payload.cart);
      if (!cart) return { turn: base, state };
      const nextCart = !turn.cart || cart.version >= turn.cart.version ? cart : turn.cart;
      return { turn: { ...base, cart: nextCart }, state };
    }
    case "preview_ready": {
      const payload = event as EventOf<"preview_ready">;
      const preview = guardPreview(payload.preview);
      if (!preview) return { turn: base, state };
      return {
        turn: { ...base, preview, approval: emptyApprovalUiState() },
        state
      };
    }
    case "clarification_required": {
      const payload = event as EventOf<"clarification_required">;
      return {
        turn: { ...base, clarification: typeof payload.message === "string" ? payload.message : turn.clarification },
        state
      };
    }
    case "error": {
      const payload = event as EventOf<"error">;
      return {
        turn: {
          ...base,
          status: "failed",
          error: {
            code: typeof payload.code === "string" ? payload.code : "CHAT_ERROR",
            message: typeof payload.message === "string" ? payload.message : "Genie could not complete this reply."
          }
        },
        state
      };
    }
    case "done": {
      const payload = event as EventOf<"done">;
      const result = guardDoneResult(payload.result);
      if (!result) {
        return {
          turn: { ...base, status: "failed", error: { code: "INVALID_DONE", message: "The final response could not be read. Nothing was retried automatically." } },
          state
        };
      }
      const preview = result.preview === null || result.preview === undefined
        ? turn.preview : (guardPreview(result.preview) ?? turn.preview);
      const cart = result.cart === null || result.cart === undefined
        ? turn.cart : (guardCart(result.cart) ?? turn.cart);
      const order = result.order === null || result.order === undefined
        ? turn.order : (guardOrder(result.order) ?? turn.order);
      const constraints = normalizeConstraints(result.constraints) ?? turn.constraints;
      const nextState = result.conversationId && state.conversationId === null
        ? { ...state, conversationId: result.conversationId } : state;
      const nextTurn: ChatTurn = {
        ...base,
        finalReply: result.reply !== undefined ? result.reply : turn.finalReply,
        constraints,
        preview,
        cart: cart && (!turn.cart || cart.version >= turn.cart.version) ? cart : turn.cart,
        order,
        clarification: result.clarification !== undefined ? result.clarification : turn.clarification,
        status: "complete",
        error: null
      };
      return { turn: nextTurn, state: nextState };
    }
    default:
      return { turn: base, state };
  }
}

/**
 * Applies one typed SSE event. Sequence deduplication and execution scoping
 * prevent duplicate or stale frames from corrupting text, tool activity or cards.
 */
export function applyChatEvent(state: GenieState, event: ChatEvent): GenieState {
  const last = state.turns.at(-1);
  if (!last || last.status !== "streaming") return state;
  if (typeof event.executionId !== "string" || typeof event.sequence !== "number" || !Number.isFinite(event.sequence)) {
    return state;
  }
  if (last.executionId !== null && last.executionId !== event.executionId) return state;
  if (event.sequence <= last.lastSequence) return state;
  const { turn, state: nextState } = applyEventToTurn(state, last, event);
  return updateTurn(nextState, last.id, () => turn);
}

/** Runs one or more already-validated events through the reducer in order. */
export function applyChatEvents(state: GenieState, events: readonly ChatEvent[]): GenieState {
  return events.reduce(applyChatEvent, state);
}

export function finishStream(
  state: GenieState,
  turnId: string,
  outcome: "ended" | "aborted" | "disconnected",
  message = "The connection ended before the response completed. Nothing was retried automatically."
): GenieState {
  return updateTurn(state, turnId, (turn) => {
    if (turn.status !== "streaming") return turn;
    if (outcome === "aborted") {
      return { ...turn, status: "stopped", stopped: true };
    }
    if (outcome === "disconnected") {
      return { ...turn, status: "failed", error: { code: "STREAM_DISCONNECTED", message } };
    }
    return {
      ...turn,
      status: "failed",
      error: {
        code: "STREAM_INCOMPLETE",
        message: "The response ended before it completed. Nothing was retried automatically; send your message again if needed."
      }
    };
  });
}

export function failTurn(state: GenieState, turnId: string, code: string, message: string): GenieState {
  return updateTurn(state, turnId, (turn) => turn.status === "streaming"
    ? { ...turn, status: "failed", error: { code, message } }
    : turn);
}

/** Authoritative reply precedence: final `done` reply, then `assistant_completed`, then deltas. */
export function turnDisplayText(turn: ChatTurn): string {
  return turn.finalReply ?? turn.completedReply ?? turn.draftText;
}

/** Reply text safe to place in the DOM: plain text only, credentials and references redacted. */
export function safeTurnReply(turn: ChatTurn): string {
  return redactForDisplay(turnDisplayText(turn));
}

export function isToolActive(turn: ChatTurn): boolean {
  return turn.tools.some((tool) => tool.status === "pending");
}

export function approvalReferenceFor(turn: Pick<ChatTurn, "approval" | "preview">): string | null {
  const resultRef = turn.approval.result?.approval?.approvalReference;
  if (resultRef) return resultRef;
  return turn.preview?.approvalReference ?? null;
}

export function setApprovalPending(state: GenieState, turnId: string, action: ApprovalAction): GenieState {
  return updateTurn(state, turnId, (turn) => {
    if (turn.approval.pending) return turn;
    return { ...turn, approval: { ...turn.approval, pending: true, action, networkError: null } };
  });
}

export function setApprovalResult(state: GenieState, turnId: string, result: ApprovalResult): GenieState {
  return updateTurn(state, turnId, (turn) => ({
    ...turn,
    approval: { ...turn.approval, pending: false, result, networkError: null }
  }));
}

export function setApprovalNetworkError(state: GenieState, turnId: string, message: string): GenieState {
  return updateTurn(state, turnId, (turn) => ({
    ...turn,
    approval: { ...turn.approval, pending: false, networkError: { code: "APPROVAL_UNCERTAIN", message } }
  }));
}

export function beginCancellation(state: GenieState, orderId: string): GenieState {
  if (!state.conversationId) return state;
  return {
    ...state,
    cancellation: {
      orderId,
      conversationId: state.conversationId,
      pending: true,
      lastAction: "request",
      result: null,
      networkError: null
    }
  };
}

export function beginCancellationApprove(state: GenieState): GenieState {
  if (!state.cancellation || state.cancellation.pending) return state;
  return {
    ...state,
    cancellation: { ...state.cancellation, pending: true, lastAction: "approve", networkError: null }
  };
}

export function setCancellationResult(state: GenieState, result: ApprovalResult): GenieState {
  if (!state.cancellation) return state;
  return {
    ...state,
    cancellation: { ...state.cancellation, pending: false, result, networkError: null }
  };
}

export function setCancellationNetworkError(state: GenieState, message: string): GenieState {
  if (!state.cancellation) return state;
  return {
    ...state,
    cancellation: { ...state.cancellation, pending: false, networkError: { code: "APPROVAL_UNCERTAIN", message } }
  };
}

export function dismissCancellation(state: GenieState): GenieState {
  return { ...state, cancellation: null };
}

export function trackedOrderFromResult(result: ApprovalResult | null): ApprovalTrackedOrder | null {
  return result?.trackedOrder ?? null;
}
