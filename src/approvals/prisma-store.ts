import "server-only";
import { Prisma } from "../generated/prisma/client.ts";
import { digest } from "../auth/credentials.ts";
import type {
  ApprovalConstraints,
  ApprovalReceipt,
  ApprovalSnapshot,
  ApprovalStage,
  ApprovalTrackedOrder
} from "../commerce/approvals.ts";
import { getPrisma } from "../lib/prisma.ts";
import type {
  ApprovalPatch,
  ApprovalRecord,
  ApprovalStore,
  CreateCancellationApprovalInput,
  CreateOrderApprovalInput
} from "./store.ts";

const states: Record<string, ApprovalStage> = {
  AWAITING_APPROVAL: "awaiting_approval",
  AWAITING_SECOND_APPROVAL: "awaiting_second_approval",
  PLACED: "placed",
  CANCELLATION_REQUESTED: "cancellation_requested",
  CANCELLED: "cancelled",
  EXPIRED: "expired",
  STALE: "stale",
  FAILED: "failed"
};

const dbStates: Record<ApprovalStage, "AWAITING_APPROVAL" | "AWAITING_SECOND_APPROVAL" | "PLACED" | "CANCELLATION_REQUESTED" | "CANCELLED" | "EXPIRED" | "STALE" | "FAILED"> = {
  awaiting_approval: "AWAITING_APPROVAL",
  awaiting_second_approval: "AWAITING_SECOND_APPROVAL",
  placed: "PLACED",
  cancellation_requested: "CANCELLATION_REQUESTED",
  cancelled: "CANCELLED",
  expired: "EXPIRED",
  stale: "STALE",
  failed: "FAILED"
};

type Row = {
  id: string;
  referenceHash: string;
  userId: string;
  conversationId: string;
  kind: "ORDER" | "CANCELLATION";
  state: string;
  previewId: string | null;
  orderId: string | null;
  confirmationId: string | null;
  idempotencyKey: string | null;
  secondApprovalId: string | null;
  constraints: unknown;
  snapshot: unknown;
  orderSnapshot: unknown;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

function mapRow(row: Row): ApprovalRecord {
  const base = {
    id: row.id,
    referenceHash: row.referenceHash,
    userId: row.userId,
    conversationId: row.conversationId,
    state: states[row.state] ?? "failed",
    snapshot: row.snapshot as ApprovalSnapshot,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
  if (row.kind === "ORDER") {
    return {
      ...base,
      kind: "order",
      previewId: row.previewId,
      orderId: row.orderId,
      confirmationId: row.confirmationId,
      idempotencyKey: row.idempotencyKey,
      secondApprovalId: row.secondApprovalId,
      constraints: (row.constraints ?? null) as ApprovalConstraints | null,
      orderSnapshot: (row.orderSnapshot ?? null) as ApprovalReceipt | null
    };
  }
  return {
    ...base,
    kind: "cancellation",
    previewId: null,
    orderId: row.orderId ?? "",
    confirmationId: null,
    idempotencyKey: null,
    secondApprovalId: null,
    constraints: null,
    orderSnapshot: (row.orderSnapshot ?? null) as ApprovalTrackedOrder | null
  };
}

export function createPrismaApprovalStore(): ApprovalStore {
  return {
    async createOrderApproval(input: CreateOrderApprovalInput) {
      const preview = await getPrisma().orderPreview.findFirst({
        where: { userId: input.userId, confirmationTokenHash: digest(input.confirmationId) },
        select: { id: true, confirmationsNeeded: true }
      });
      if (!preview) throw new Error("Approval preview not found");
      if (preview.confirmationsNeeded !== input.snapshot.requiredApprovals) {
        throw new Error("Approval preview mismatch");
      }
      const row = await getPrisma().chatApproval.create({
        data: {
          id: input.id,
          referenceHash: input.referenceHash,
          userId: input.userId,
          conversationId: input.conversationId,
          kind: "ORDER",
          state: "AWAITING_APPROVAL",
          previewId: preview.id,
          confirmationId: input.confirmationId,
          idempotencyKey: input.idempotencyKey,
          constraints: input.constraints as unknown as Prisma.InputJsonValue,
          snapshot: input.snapshot as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(input.expiresAt)
        }
      });
      return mapRow(row as never);
    },
    async createCancellationApproval(input: CreateCancellationApprovalInput) {
      const order = await getPrisma().order.findFirst({
        where: { id: input.orderId, userId: input.userId },
        select: { id: true }
      });
      if (!order) throw new Error("Approval order not found");
      const row = await getPrisma().chatApproval.create({
        data: {
          id: input.id,
          referenceHash: input.referenceHash,
          userId: input.userId,
          conversationId: input.conversationId,
          kind: "CANCELLATION",
          state: "CANCELLATION_REQUESTED",
          orderId: input.orderId,
          snapshot: input.snapshot as unknown as Prisma.InputJsonValue,
          orderSnapshot: input.orderSnapshot as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(input.expiresAt)
        }
      });
      return mapRow(row as never);
    },
    async findByReference(userId, referenceHash) {
      const row = await getPrisma().chatApproval.findFirst({
        where: { userId, referenceHash }
      });
      return row ? mapRow(row as never) : null;
    },
    async update(userId, id, patch: ApprovalPatch) {
      const data: Record<string, unknown> = {};
      if (patch.state !== undefined) data.state = dbStates[patch.state];
      if (patch.orderId !== undefined) data.orderId = patch.orderId;
      if (patch.secondApprovalId !== undefined) data.secondApprovalId = patch.secondApprovalId;
      if (patch.orderSnapshot !== undefined) {
        data.orderSnapshot = patch.orderSnapshot === null
          ? Prisma.DbNull
          : (patch.orderSnapshot as unknown as Prisma.InputJsonValue);
      }
      if (Object.keys(data).length === 0) {
        const current = await getPrisma().chatApproval.findFirst({ where: { id, userId } });
        return current ? mapRow(current as never) : null;
      }
      const updated = await getPrisma().chatApproval.updateMany({
        where: { id, userId },
        data: data as never
      });
      if (updated.count !== 1) return null;
      const row = await getPrisma().chatApproval.findFirst({ where: { id, userId } });
      return row ? mapRow(row as never) : null;
    }
  };
}
