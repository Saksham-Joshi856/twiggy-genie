import { authenticate, bodyOf, sameOrigin } from "../auth/handlers.ts";
import type { AccountStore } from "../auth/store.ts";
import type { ConversationStore } from "../chat/conversations.ts";
import {
  APPROVAL_REFERENCE_PATTERN,
  emptyApprovalResult,
  type ApprovalOutcome,
  type ApprovalResult
} from "../commerce/approvals.ts";
import type { McpClient } from "../mcp/client.ts";
import { createApprovalService } from "./service.ts";
import type { ApprovalStore } from "./store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPROVAL_RATE_LIMIT = 60;
const attempts = new Map<string, { until: number; count: number }>();

function tooManyApprovals(userId: string): boolean {
  const now = Date.now();
  const entry = attempts.get(userId);
  if (entry && entry.until > now) {
    entry.count += 1;
    return entry.count > APPROVAL_RATE_LIMIT;
  }
  if (attempts.size >= 2000) {
    for (const [id, value] of attempts) if (value.until <= now) attempts.delete(id);
    if (attempts.size >= 2000) return true;
  }
  attempts.set(userId, { until: now + 60_000, count: 1 });
  return false;
}

export type ApprovalHandlerDeps = {
  accounts: AccountStore;
  conversations: ConversationStore;
  approvals: ApprovalStore;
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

function respond(result: ApprovalResult, status: number, extra?: Record<string, string>): Response {
  return Response.json(result, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      Vary: "Origin",
      ...extra
    }
  });
}

function failed(status: number, code: string, reason: string): Response {
  return respond(emptyApprovalResult("failed", { code, reason }), status);
}

async function requireWebSession(request: Request, accounts: AccountStore) {
  if (request.headers.has("authorization")) {
    return failed(401, "INVALID_SESSION", "Use the signed-in Twiggy app to approve.");
  }
  const user = await authenticate(request, accounts);
  if (!user) return failed(401, "INVALID_SESSION", "Please sign in again.");
  if (!sameOrigin(request)) {
    return failed(403, "INVALID_ORIGIN", "Use the Twiggy approval page.");
  }
  if (tooManyApprovals(user.id)) {
    return failed(429, "RATE_LIMITED", "Too many approval attempts. Try again in a minute.");
  }
  return user;
}

function serviceFor(deps: ApprovalHandlerDeps) {
  return createApprovalService({
    approvals: deps.approvals,
    conversations: deps.conversations,
    accounts: deps.accounts,
    env: deps.env,
    createMcpClient: deps.createMcpClient,
    resolveMcpUrl: deps.resolveMcpUrl,
    now: deps.now,
    previewLifetimeMs: deps.previewLifetimeMs,
    delegatedCredentialLifetimeMs: deps.delegatedCredentialLifetimeMs
  });
}

function outcomeResponse(outcome: ApprovalOutcome): Response {
  return respond(outcome.result, outcome.status);
}

export async function handleApproval(request: Request, deps: ApprovalHandlerDeps): Promise<Response> {
  try {
    if (request.method !== "POST") return failed(405, "METHOD_NOT_ALLOWED", "Use POST.");
    if (new URL(request.url).search) return failed(400, "INVALID_INPUT", "Approval requests take no parameters.");
    const user = await requireWebSession(request, deps.accounts);
    if (user instanceof Response) return user;
    const body = await bodyOf(request, ["approvalReference", "confirmSecond"]);
    if (!body || typeof body.approvalReference !== "string" ||
        !APPROVAL_REFERENCE_PATTERN.test(body.approvalReference) ||
        (body.confirmSecond !== undefined && typeof body.confirmSecond !== "boolean")) {
      return failed(400, "INVALID_INPUT", "Send a valid approval reference.");
    }
    const outcome = await serviceFor(deps).approve({
      identity: user,
      reference: body.approvalReference,
      secondConfirmed: body.confirmSecond === true,
      signal: request.signal
    });
    return outcomeResponse(outcome);
  } catch {
    return failed(503, "APPROVAL_UNAVAILABLE", "Could not verify this approval. Retry the same approval.");
  }
}

export async function handleCancellationRequest(request: Request, deps: ApprovalHandlerDeps): Promise<Response> {
  try {
    if (request.method !== "POST") return failed(405, "METHOD_NOT_ALLOWED", "Use POST.");
    if (new URL(request.url).search) return failed(400, "INVALID_INPUT", "Cancellation requests take no parameters.");
    const user = await requireWebSession(request, deps.accounts);
    if (user instanceof Response) return user;
    const body = await bodyOf(request, ["conversationId", "orderId"]);
    if (!body || typeof body.conversationId !== "string" || !UUID.test(body.conversationId) ||
        typeof body.orderId !== "string" || !UUID.test(body.orderId)) {
      return failed(400, "INVALID_INPUT", "Send a valid conversation ID and order ID.");
    }
    const outcome = await serviceFor(deps).requestCancellation({
      identity: user,
      conversationId: body.conversationId,
      orderId: body.orderId,
      signal: request.signal
    });
    return outcomeResponse(outcome);
  } catch {
    return failed(503, "APPROVAL_UNAVAILABLE", "Could not verify this cancellation. Retry the same request.");
  }
}
