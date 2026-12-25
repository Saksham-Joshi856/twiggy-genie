import { digest } from "../auth/credentials.ts";
import type {
  ApprovalConstraints,
  ApprovalReceipt,
  ApprovalSnapshot,
  ApprovalStage,
  ApprovalTrackedOrder
} from "../commerce/approvals.ts";

export type StoredOrderApproval = {
  id: string;
  referenceHash: string;
  userId: string;
  conversationId: string;
  kind: "order";
  state: ApprovalStage;
  previewId: string | null;
  orderId: string | null;
  confirmationId: string | null;
  idempotencyKey: string | null;
  secondApprovalId: string | null;
  constraints: ApprovalConstraints | null;
  snapshot: ApprovalSnapshot;
  orderSnapshot: ApprovalReceipt | null;
};

export type StoredCancellationApproval = {
  id: string;
  referenceHash: string;
  userId: string;
  conversationId: string;
  kind: "cancellation";
  state: ApprovalStage;
  previewId: null;
  orderId: string;
  confirmationId: null;
  idempotencyKey: null;
  secondApprovalId: null;
  constraints: null;
  snapshot: ApprovalSnapshot;
  orderSnapshot: ApprovalTrackedOrder | null;
};

export type ApprovalRecord = (StoredOrderApproval | StoredCancellationApproval) & {
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateOrderApprovalInput = {
  id: string;
  referenceHash: string;
  userId: string;
  conversationId: string;
  confirmationId: string;
  idempotencyKey: string;
  constraints: ApprovalConstraints;
  snapshot: ApprovalSnapshot;
  expiresAt: string;
};

export type CreateCancellationApprovalInput = {
  id: string;
  referenceHash: string;
  userId: string;
  conversationId: string;
  orderId: string;
  snapshot: ApprovalSnapshot;
  orderSnapshot: ApprovalTrackedOrder;
  expiresAt: string;
};

export type ApprovalPatch = {
  state?: ApprovalStage;
  orderId?: string | null;
  secondApprovalId?: string | null;
  orderSnapshot?: ApprovalReceipt | ApprovalTrackedOrder | null;
};

export type ApprovalStore = {
  createOrderApproval(input: CreateOrderApprovalInput): Promise<ApprovalRecord>;
  createCancellationApproval(input: CreateCancellationApprovalInput): Promise<ApprovalRecord>;
  findByReference(userId: string, referenceHash: string): Promise<ApprovalRecord | null>;
  update(userId: string, id: string, patch: ApprovalPatch): Promise<ApprovalRecord | null>;
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** Offline test store. Production uses the Prisma-backed implementation. */
export function createMemoryApprovalStore(): ApprovalStore {
  const records = new Map<string, ApprovalRecord>();
  const key = (userId: string, hash: string) => userId + ":" + hash;

  async function save(record: ApprovalRecord): Promise<ApprovalRecord> {
    records.set(key(record.userId, record.referenceHash), record);
    return clone(record);
  }

  async function update(userId: string, id: string, patch: ApprovalPatch): Promise<ApprovalRecord | null> {
    for (const record of records.values()) {
      if (record.userId !== userId || record.id !== id) continue;
      if (patch.state !== undefined) record.state = patch.state;
      if (patch.orderId !== undefined) {
        if (record.kind === "order") record.orderId = patch.orderId;
      }
      if (patch.secondApprovalId !== undefined && record.kind === "order") {
        record.secondApprovalId = patch.secondApprovalId;
      }
      if (patch.orderSnapshot !== undefined) {
        record.orderSnapshot = clone(patch.orderSnapshot) as never;
      }
      record.updatedAt = new Date().toISOString();
      return clone(record);
    }
    return null;
  }

  return {
    async createOrderApproval(input) {
      const timestamp = new Date().toISOString();
      const record: ApprovalRecord = {
        ...clone(input),
        kind: "order",
        state: "awaiting_approval",
        previewId: "preview:" + digest(input.confirmationId),
        orderId: null,
        secondApprovalId: null,
        orderSnapshot: null,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      return save(record);
    },
    async createCancellationApproval(input) {
      const timestamp = new Date().toISOString();
      const record: ApprovalRecord = {
        ...clone(input),
        kind: "cancellation",
        state: "cancellation_requested",
        previewId: null,
        confirmationId: null,
        idempotencyKey: null,
        secondApprovalId: null,
        constraints: null,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      return save(record);
    },
    async findByReference(userId, referenceHash) {
      const record = records.get(key(userId, referenceHash));
      if (!record || record.userId !== userId) return null;
      return clone(record);
    },
    update
  };
}
