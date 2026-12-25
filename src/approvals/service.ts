import { randomBytes, randomUUID } from "node:crypto";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { digest } from "../auth/credentials.ts";
import {
  DEFAULT_DELEGATED_MCP_LIFETIME_MS,
  issueDelegatedMcpCredential,
  revokeDelegatedMcpCredential
} from "../auth/delegation.ts";
import type { AccountStore, Identity } from "../auth/store.ts";
import {
  effectiveConstraints,
  type ConversationStore,
  type SavedProfileSnapshot
} from "../chat/conversations.ts";
import {
  APPROVAL_LIFETIME_MS,
  approvalConstraints,
  approvalView,
  emptyApprovalResult,
  sameApprovalConstraints,
  type ApprovalConstraints,
  type ApprovalItem,
  type ApprovalOutcome,
  type ApprovalReceipt,
  type ApprovalRestaurant,
  type ApprovalResult,
  type ApprovalSnapshot,
  type ApprovalTrackedOrder
} from "../commerce/approvals.ts";
import {
  assertApprovalToolPermitted,
  classifyMcpError,
  createMcpClient,
  McpClientError,
  resolveMcpServerUrl,
  type McpClient
} from "../mcp/client.ts";
import { placeOrderOutputSchema, trackedOrderOutputSchema } from "../mcp/tools.ts";
import type {
  ApprovalRecord,
  ApprovalStore,
  CreateCancellationApprovalInput,
  CreateOrderApprovalInput
} from "./store.ts";

const APPROVAL_TOOL_TIMEOUT_MS = 15_000;
const SAFE_FAILURE_REASON = "Could not verify this approval. Retry the same approval.";
const STALE_CODES = new Set([
  "STALE_PREVIEW", "STALE_CART", "PREVIEW_MISMATCH", "DIET", "ALLERGEN",
  "MISSING_ALLERGEN_DATA", "UNSUPPORTED_ALLERGEN", "CLOSED", "MIXED_RESTAURANTS",
  "CITY_MISMATCH", "OVER_BUDGET", "TOO_SLOW", "INVALID_QUANTITY", "INVALID_LINE",
  "INVALID_TOTAL", "EMPTY_CART", "CONSTRAINTS_CHANGED"
]);

type ToolClient = Pick<McpClient, "callTool">;
type ToolResultLike = Pick<CallToolResult, "isError" | "content" | "structuredContent">;

export type ApprovalServiceDeps = {
  approvals: ApprovalStore;
  conversations: ConversationStore;
  accounts: AccountStore;
  env?: Record<string, string | undefined>;
  createMcpClient?: (options: {
    url: string | URL;
    token: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }) => McpClient;
  resolveMcpUrl?: (raw: string | URL | undefined, env?: Record<string, string | undefined>) => URL;
  now?: () => number;
  previewLifetimeMs?: number;
  delegatedCredentialLifetimeMs?: number;
};

export type RegisterPreviewInput = {
  approvals: ApprovalStore;
  userId: string;
  conversationId: string;
  confirmationId: string;
  expiresAt: string;
  cartVersion: number;
  restaurant: ApprovalRestaurant;
  items: ApprovalItem[];
  totalRupees: string;
  etaMinutes: number;
  requiredApprovals: 1 | 2;
  constraints: ApprovalConstraints;
};

export async function registerPreviewApproval(input: RegisterPreviewInput): Promise<string> {
  const id = randomUUID();
  const reference = "apr_" + randomBytes(32).toString("base64url");
  const snapshot: ApprovalSnapshot = {
    restaurant: { ...input.restaurant },
    items: input.items.map((item) => ({ ...item })),
    totalRupees: input.totalRupees,
    etaMinutes: input.etaMinutes,
    cartVersion: input.cartVersion,
    expiresAt: input.expiresAt,
    requiredApprovals: input.requiredApprovals
  };
  const create: CreateOrderApprovalInput = {
    id,
    referenceHash: digest(reference),
    userId: input.userId,
    conversationId: input.conversationId,
    confirmationId: input.confirmationId,
    idempotencyKey: "chat-" + id,
    constraints: input.constraints,
    snapshot,
    expiresAt: input.expiresAt
  };
  await input.approvals.createOrderApproval(create);
  return reference;
}

function savedSnapshot(identity: Identity): SavedProfileSnapshot {
  return {
    city: identity.profile.city,
    diet: identity.profile.diet,
    allergens: [...identity.profile.allergens] as SavedProfileSnapshot["allergens"],
    budgetPaise: identity.profile.budgetPaise,
    maxDeliveryMinutes: identity.profile.maxDeliveryMinutes
  };
}

function redact(text: string): string {
  return text
    .replace(/\b(?:pat|eval|web)_[\w-]{43}\b/g, "[redacted]")
    .replace(/\b(?:ord|apr)_[\w-]{43}\b/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}

function toolError(result: ToolResultLike): { code: string; reason: string } {
  const raw = result.content?.find((item) => item.type === "text")?.text ?? "";
  const match = /Error \[([A-Z_]+)\]:\s*([\s\S]*)/.exec(raw);
  const reason = (match?.[2] ?? raw).replace(/\s+/g, " ").trim().slice(0, 300);
  return {
    code: match?.[1] ?? "TOOL_ERROR",
    reason: redact(reason || "The request could not be completed.")
  };
}

function trackedOrderView(output: ReturnType<typeof trackedOrderOutputSchema.parse>): ApprovalTrackedOrder {
  return {
    orderId: output.orderId,
    status: output.status,
    estimatedDeliveryAt: output.estimatedDeliveryAt,
    timeline: output.timeline.map((event) => ({ status: event.status, at: event.at })),
    restaurant: { restaurantId: output.restaurant.restaurantId, name: output.restaurant.name },
    items: output.items.map((item) => ({
      dishId: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unitRupees: item.unitRupees,
      lineRupees: item.lineRupees
    })),
    totalRupees: output.totalRupees,
    etaMinutes: output.etaMinutes,
    placedAt: output.placedAt,
    canCancel: output.canCancel
  };
}

function viewOf(record: ApprovalRecord, reference: string, stage = record.state) {
  return approvalView(reference, record.kind, record.snapshot, stage);
}

type ToolCallOutcome =
  | { result: ToolResultLike }
  | { failure: { code: string; reason: string; uncertain: boolean } };

function isErrorResult(result: ToolResultLike): result is ToolResultLike & { isError: true } {
  return result.isError === true;
}

export function createApprovalService(deps: ApprovalServiceDeps) {
  const now = deps.now ?? Date.now;
  const previewLifetimeMs = deps.previewLifetimeMs ?? APPROVAL_LIFETIME_MS;

  async function callTool(
    client: ToolClient,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<ToolCallOutcome> {
    assertApprovalToolPermitted(name);
    const timeout = AbortSignal.timeout(APPROVAL_TOOL_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const result = await client.callTool(name, args, combined);
      return { result: result as ToolResultLike };
    } catch (err) {
      if (err instanceof McpClientError) {
        return {
          failure: {
            code: err.code,
            reason: "Could not reach the order service.",
            uncertain: err.code === "MCP_CALL_FAILED"
          }
        };
      }
      return {
        failure: { code: "MCP_CALL_FAILED", reason: "Could not reach the order service.", uncertain: true }
      };
    }
  }

  async function withMcp<T>(
    identity: Identity,
    signal: AbortSignal | undefined,
    fn: (client: ToolClient) => Promise<T>
  ): Promise<{ value: T } | { failure: { code: string; reason: string; uncertain: boolean } }> {
    const env = deps.env ?? process.env;
    const resolveUrl = deps.resolveMcpUrl ?? resolveMcpServerUrl;
    const createClient = deps.createMcpClient ?? createMcpClient;
    let credential: { token: string; tokenId: string; expiresAt: Date } | undefined;
    let client: McpClient | undefined;
    try {
      const url = resolveUrl(undefined, env);
      credential = await issueDelegatedMcpCredential(
        deps.accounts,
        identity,
        deps.delegatedCredentialLifetimeMs ?? DEFAULT_DELEGATED_MCP_LIFETIME_MS
      );
      client = createClient({ url, token: credential.token, timeoutMs: APPROVAL_TOOL_TIMEOUT_MS });
      await client.connect(signal);
      return { value: await fn(client) };
    } catch (error) {
      const classification = classifyMcpError(error);
      console.error(JSON.stringify({
        event: "mcp_approval_connect_failed",
        stage: "connect",
        durationMs: null,
        classification: classification.classification,
        httpStatus: classification.httpStatus ?? null,
        message: classification.message
      }));
      return {
        failure: { code: "APPROVAL_UNAVAILABLE", reason: SAFE_FAILURE_REASON, uncertain: false }
      };
    } finally {
      if (client) {
        try { await client.close(); } catch { /* cleanup */ }
      }
      if (credential) {
        await revokeDelegatedMcpCredential(deps.accounts, identity, credential);
      }
    }
  }

  function failure(
    status: number,
    state: ApprovalResult["state"],
    code: string,
    reason: string,
    extras: Partial<ApprovalResult> = {}
  ): ApprovalOutcome {
    return {
      status,
      result: emptyApprovalResult(state, { code, reason }, extras)
    };
  }

  function storedFailure(record: ApprovalRecord, reference: string, status: number): ApprovalOutcome {
    const approval = viewOf(record, reference);
    if (record.state === "expired") {
      return failure(status, "expired", "PREVIEW_EXPIRED", "This preview expired. Review your cart again.", { approval });
    }
    if (record.state === "stale") {
      return failure(status, "stale", "STALE_PREVIEW", "This preview is no longer valid. Review a fresh preview.", { approval });
    }
    if (record.state === "cancelled") {
      return {
        status: 200,
        result: {
          state: "cancelled",
          approval,
          order: null,
          trackedOrder: record.kind === "cancellation" ? record.orderSnapshot : null,
          replayed: true,
          error: null
        }
      };
    }
    if (record.state === "placed" && record.kind === "order" && record.orderSnapshot) {
      const stored = record.orderSnapshot as ApprovalReceipt;
      return {
        status: 200,
        result: {
          state: "placed",
          approval,
          order: { ...stored, replayed: true },
          trackedOrder: null,
          replayed: true,
          error: null
        }
      };
    }
    const cancellationTooLate = record.kind === "cancellation" &&
      record.orderSnapshot !== null && record.orderSnapshot.status !== "CANCELLED" &&
      record.orderSnapshot.canCancel === false;
    return failure(
      status,
      "failed",
      cancellationTooLate ? "TOO_LATE_TO_CANCEL" : "APPROVAL_FAILED",
      cancellationTooLate ? "Cancellation closed when preparation started." : "This approval request failed. Start a new request.",
      {
        approval,
        trackedOrder: record.kind === "cancellation" ? record.orderSnapshot : null
      }
    );
  }

  async function approveOrder(
    identity: Identity,
    record: ApprovalRecord & { kind: "order" },
    reference: string,
    secondConfirmed: boolean,
    signal?: AbortSignal
  ): Promise<ApprovalOutcome> {
    const conversation = await deps.conversations.get(identity.id, record.conversationId);
    if (!conversation) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "stale" });
      const approval = viewOf(updated ?? { ...record, state: "stale" }, reference);
      return failure(409, "stale", "CONVERSATION_CHANGED", "Conversation no longer matches this preview. Request a fresh preview.", { approval });
    }
    if (record.state === "placed" || record.state === "expired" || record.state === "stale" || record.state === "failed") {
      return storedFailure(record, reference, record.state === "expired" ? 410 : 409);
    }
    if (record.state !== "awaiting_approval" && record.state !== "awaiting_second_approval") {
      return storedFailure(record, reference, 409);
    }
    if (now() >= Date.parse(record.expiresAt)) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "expired" });
      return failure(410, "expired", "PREVIEW_EXPIRED", "This preview expired. Review your cart again.", {
        approval: viewOf(updated ?? { ...record, state: "expired" }, reference)
      });
    }
    const currentConstraints = approvalConstraints(
      effectiveConstraints(conversation.intent ?? {}, savedSnapshot(identity))
    );
    if (record.constraints && !sameApprovalConstraints(record.constraints, currentConstraints)) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "stale" });
      return failure(409, "stale", "CONSTRAINTS_CHANGED", "Ordering constraints changed after this preview. Request a fresh preview.", {
        approval: viewOf(updated ?? { ...record, state: "stale" }, reference)
      });
    }
    if (!record.confirmationId || !record.idempotencyKey) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "failed" });
      return failure(409, "failed", "INVALID_APPROVAL", "This approval request is incomplete. Request a fresh preview.", {
        approval: viewOf(updated ?? { ...record, state: "failed" }, reference)
      });
    }
    if (record.state === "awaiting_second_approval" && !record.secondApprovalId) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "failed" });
      return failure(409, "failed", "INVALID_APPROVAL", "This approval stage is incomplete. Request a fresh preview.", {
        approval: viewOf(updated ?? { ...record, state: "failed" }, reference)
      });
    }
    if (record.state === "awaiting_approval" && secondConfirmed) {
      const required = record.snapshot?.requiredApprovals ?? 1;
      return required === 2
        ? failure(409, "awaiting_approval", "SECOND_APPROVAL_NOT_READY", "Complete the first approval before the second confirmation.", {
            approval: viewOf(record, reference)
          })
        : failure(409, "awaiting_approval", "INVALID_APPROVAL_STAGE", "This order needs one approval.", {
            approval: viewOf(record, reference)
          });
    }
    if (record.state === "awaiting_second_approval" && !secondConfirmed) {
      // A repeated or double-clicked first action must not act as the second approval.
      return {
        status: 202,
        result: {
          state: "awaiting_second_approval",
          approval: viewOf(record, reference, "awaiting_second_approval"),
          order: null,
          trackedOrder: null,
          replayed: true,
          error: null
        }
      };
    }

    const args: Record<string, unknown> = {
      confirmationId: record.confirmationId,
      approved: true,
      idempotencyKey: record.idempotencyKey,
      ...(record.state === "awaiting_second_approval" && record.secondApprovalId
        ? { secondApprovalId: record.secondApprovalId }
        : {})
    };

    type PlacementOutcome =
      | { kind: "error"; code: string; reason: string }
      | { kind: "uncertain" }
      | { kind: "confirm_again"; secondApprovalId: string | null }
      | { kind: "placed"; receipt: ApprovalReceipt; replayed: boolean };

    const executed = await withMcp(identity, signal, async (client): Promise<PlacementOutcome> => {
      const call = await callTool(client, "place_order", args, signal);
      if ("failure" in call) {
        return call.failure.uncertain
          ? { kind: "uncertain" }
          : { kind: "error", code: call.failure.code, reason: call.failure.reason };
      }
      if (isErrorResult(call.result)) {
        return { kind: "error", ...toolError(call.result) };
      }
      const parsed = placeOrderOutputSchema.safeParse(call.result.structuredContent);
      if (!parsed.success) return { kind: "uncertain" };
      if (parsed.data.state === "confirm_again") {
        return { kind: "confirm_again", secondApprovalId: parsed.data.secondApprovalId };
      }
      if (!parsed.data.order) return { kind: "uncertain" };
      const order = parsed.data.order;
      return {
        kind: "placed",
        replayed: parsed.data.replayed === true,
        receipt: {
          orderId: order.orderId,
          status: order.status,
          totalRupees: order.totalRupees,
          etaMinutes: order.etaMinutes,
          placedAt: order.placedAt,
          replayed: parsed.data.replayed === true
        }
      };
    });

    if ("failure" in executed) {
      return failure(503, "failed", "APPROVAL_UNAVAILABLE", SAFE_FAILURE_REASON, {
        approval: viewOf(record, reference)
      });
    }
    const outcome = executed.value;
    if (outcome.kind === "uncertain") {
      return failure(503, "failed", "APPROVAL_UNCERTAIN", "The result is uncertain. Retry this same approval to check the outcome safely.", {
        approval: viewOf(record, reference)
      });
    }
    if (outcome.kind === "error") {
      if (outcome.code === "PREVIEW_EXPIRED") {
        const updated = await deps.approvals.update(identity.id, record.id, { state: "expired" });
        return failure(410, "expired", outcome.code, outcome.reason, {
          approval: viewOf(updated ?? { ...record, state: "expired" }, reference)
        });
      }
      if (STALE_CODES.has(outcome.code)) {
        const updated = await deps.approvals.update(identity.id, record.id, { state: "stale" });
        return failure(409, "stale", outcome.code, outcome.reason, {
          approval: viewOf(updated ?? { ...record, state: "stale" }, reference)
        });
      }
      const updated = await deps.approvals.update(identity.id, record.id, { state: "failed" });
      return failure(409, "failed", outcome.code, outcome.reason, {
        approval: viewOf(updated ?? { ...record, state: "failed" }, reference)
      });
    }
    if (outcome.kind === "confirm_again" && outcome.secondApprovalId) {
      const updated = await deps.approvals.update(identity.id, record.id, {
        state: "awaiting_second_approval",
        secondApprovalId: outcome.secondApprovalId
      });
      return {
        status: 202,
        result: {
          state: "awaiting_second_approval",
          approval: viewOf(updated ?? { ...record, state: "awaiting_second_approval" }, reference, "awaiting_second_approval"),
          order: null,
          trackedOrder: null,
          replayed: false,
          error: null
        }
      };
    }
    if (outcome.kind === "confirm_again") {
      return failure(503, "failed", "APPROVAL_UNCERTAIN", "The approval response was incomplete. Retry this same approval.", {
        approval: viewOf(record, reference)
      });
    }
    const storedReceipt: ApprovalReceipt = { ...outcome.receipt, replayed: false };
    const updated = await deps.approvals.update(identity.id, record.id, {
      state: "placed",
      orderId: outcome.receipt.orderId,
      orderSnapshot: storedReceipt
    });
    return {
      status: 200,
      result: {
        state: "placed",
        approval: viewOf(updated ?? { ...record, state: "placed" }, reference, "placed"),
        order: { ...storedReceipt, replayed: outcome.replayed },
        trackedOrder: null,
        replayed: outcome.replayed,
        error: null
      }
    };
  }

  async function approveCancellation(
    identity: Identity,
    record: ApprovalRecord & { kind: "cancellation" },
    reference: string,
    signal?: AbortSignal
  ): Promise<ApprovalOutcome> {
    const conversation = await deps.conversations.get(identity.id, record.conversationId);
    if (!conversation) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "stale" });
      return failure(409, "stale", "CONVERSATION_CHANGED", "Conversation no longer matches this approval. Request a new cancellation approval.", {
        approval: viewOf(updated ?? { ...record, state: "stale" }, reference)
      });
    }
    if (record.state === "cancelled" || record.state === "failed" || record.state === "expired" || record.state === "stale") {
      return storedFailure(record, reference, record.state === "expired" ? 410 : 409);
    }
    if (record.state !== "cancellation_requested") {
      return storedFailure(record, reference, 409);
    }
    if (now() >= Date.parse(record.expiresAt)) {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "expired" });
      return failure(410, "expired", "APPROVAL_EXPIRED", "This cancellation approval expired. Request a new one.", {
        approval: viewOf(updated ?? { ...record, state: "expired" }, reference)
      });
    }

    type CancellationOutcome =
      | { kind: "success"; tracked: ApprovalTrackedOrder }
      | { kind: "too_late"; tracked: ApprovalTrackedOrder | null }
      | { kind: "error"; code: string; reason: string }
      | { kind: "uncertain" };

    const executed = await withMcp(identity, signal, async (client): Promise<CancellationOutcome> => {
      const call = await callTool(client, "cancel_order", { orderId: record.orderId, confirmed: true }, signal);
      if ("failure" in call) {
        return call.failure.uncertain
          ? { kind: "uncertain" }
          : { kind: "error", code: call.failure.code, reason: call.failure.reason };
      }
      if (isErrorResult(call.result)) {
        const error = toolError(call.result);
        if (error.code === "TOO_LATE_TO_CANCEL") {
          const tracked = await callTool(client, "track_order", { orderId: record.orderId }, signal);
          if ("result" in tracked && !isErrorResult(tracked.result)) {
            const parsed = trackedOrderOutputSchema.safeParse(tracked.result.structuredContent);
            if (parsed.success) return { kind: "too_late", tracked: trackedOrderView(parsed.data) };
          }
          return { kind: "too_late", tracked: record.orderSnapshot };
        }
        return { kind: "error", code: error.code, reason: error.reason };
      }
      const parsed = trackedOrderOutputSchema.safeParse(call.result.structuredContent);
      if (!parsed.success || parsed.data.status !== "CANCELLED") return { kind: "uncertain" };
      return { kind: "success", tracked: trackedOrderView(parsed.data) };
    });

    if ("failure" in executed) {
      return failure(503, "failed", "APPROVAL_UNAVAILABLE", SAFE_FAILURE_REASON, {
        approval: viewOf(record, reference)
      });
    }
    const outcome = executed.value;
    if (outcome.kind === "uncertain") {
      return failure(503, "failed", "APPROVAL_UNCERTAIN", "The result is uncertain. Retry this same approval to check the outcome safely.", {
        approval: viewOf(record, reference),
        trackedOrder: record.orderSnapshot
      });
    }
    if (outcome.kind === "too_late") {
      const tracked = outcome.tracked ?? record.orderSnapshot;
      const updated = await deps.approvals.update(identity.id, record.id, {
        state: "failed",
        orderSnapshot: tracked
      });
      return failure(409, "failed", "TOO_LATE_TO_CANCEL", "Cancellation closed when preparation started.", {
        approval: viewOf(updated ?? { ...record, state: "failed" }, reference),
        trackedOrder: tracked
      });
    }
    if (outcome.kind === "error") {
      const updated = await deps.approvals.update(identity.id, record.id, { state: "failed" });
      return failure(outcome.code === "ORDER_NOT_FOUND" ? 404 : 409, "failed", outcome.code, outcome.reason, {
        approval: viewOf(updated ?? { ...record, state: "failed" }, reference)
      });
    }
    const updated = await deps.approvals.update(identity.id, record.id, {
      state: "cancelled",
      orderSnapshot: outcome.tracked
    });
    return {
      status: 200,
      result: {
        state: "cancelled",
        approval: viewOf(updated ?? { ...record, state: "cancelled" }, reference, "cancelled"),
        order: null,
        trackedOrder: outcome.tracked,
        replayed: false,
        error: null
      }
    };
  }

  return {
    async approve(input: { identity: Identity; reference: string; secondConfirmed?: boolean; signal?: AbortSignal }): Promise<ApprovalOutcome> {
      const referenceHash = digest(input.reference);
      const record = await deps.approvals.findByReference(input.identity.id, referenceHash);
      if (!record) {
        return failure(404, "failed", "APPROVAL_NOT_FOUND", "Approval request unavailable.");
      }
      if (record.kind === "order") return approveOrder(input.identity, record, input.reference, input.secondConfirmed === true, input.signal);
      if (input.secondConfirmed === true) {
        return failure(409, "failed", "INVALID_APPROVAL_STAGE", "This cancellation needs one approval.", {
          approval: viewOf(record, input.reference)
        });
      }
      return approveCancellation(input.identity, record, input.reference, input.signal);
    },

    async requestCancellation(input: {
      identity: Identity;
      conversationId: string;
      orderId: string;
      signal?: AbortSignal;
    }): Promise<ApprovalOutcome> {
      const conversation = await deps.conversations.get(input.identity.id, input.conversationId);
      if (!conversation) {
        return failure(404, "failed", "CONVERSATION_NOT_FOUND", "Conversation not found.");
      }
      const tracked = await withMcp(input.identity, input.signal, async (client) => {
        return callTool(client, "track_order", { orderId: input.orderId }, input.signal);
      });
      if ("failure" in tracked) {
        return failure(503, "failed", "APPROVAL_UNAVAILABLE", SAFE_FAILURE_REASON);
      }
      const call = tracked.value;
      if ("failure" in call) {
        return failure(
          call.failure.uncertain ? 503 : 502,
          "failed",
          call.failure.uncertain ? "APPROVAL_UNCERTAIN" : call.failure.code,
          call.failure.reason
        );
      }
      if (isErrorResult(call.result)) {
        const error = toolError(call.result);
        if (error.code === "ORDER_NOT_FOUND") {
          return failure(404, "failed", "ORDER_NOT_FOUND", "Order unavailable.");
        }
        return failure(error.code === "INVALID_INPUT" ? 400 : 502, "failed", error.code, error.reason);
      }
      const parsed = trackedOrderOutputSchema.safeParse(call.result.structuredContent);
      if (!parsed.success) {
        return failure(502, "failed", "APPROVAL_UNAVAILABLE", SAFE_FAILURE_REASON);
      }
      const order = trackedOrderView(parsed.data);
      if (order.status === "CANCELLED") {
        return {
          status: 200,
          result: {
            state: "cancelled",
            approval: null,
            order: null,
            trackedOrder: order,
            replayed: true,
            error: null
          }
        };
      }
      if (!order.canCancel) {
        return failure(409, "failed", "TOO_LATE_TO_CANCEL", "Cancellation closed when preparation started.", {
          trackedOrder: order
        });
      }
      const expiresAt = new Date(now() + previewLifetimeMs).toISOString();
      const snapshot: ApprovalSnapshot = {
        restaurant: { ...order.restaurant },
        items: order.items.map((item) => ({ ...item })),
        totalRupees: order.totalRupees,
        etaMinutes: order.etaMinutes,
        cartVersion: null,
        expiresAt,
        requiredApprovals: 1
      };
      const id = randomUUID();
      const reference = "apr_" + randomBytes(32).toString("base64url");
      const create: CreateCancellationApprovalInput = {
        id,
        referenceHash: digest(reference),
        userId: input.identity.id,
        conversationId: input.conversationId,
        orderId: input.orderId,
        snapshot,
        orderSnapshot: order,
        expiresAt
      };
      let record: ApprovalRecord;
      try {
        record = await deps.approvals.createCancellationApproval(create);
      } catch {
        return failure(503, "failed", "APPROVAL_UNAVAILABLE", SAFE_FAILURE_REASON);
      }
      return {
        status: 200,
        result: {
          state: "cancellation_requested",
          approval: viewOf(record, reference, "cancellation_requested"),
          order: null,
          trackedOrder: order,
          replayed: false,
          error: null
        }
      };
    }
  };
}

export type ApprovalService = ReturnType<typeof createApprovalService>;
