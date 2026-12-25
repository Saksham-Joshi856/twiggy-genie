-- Durable server-controlled approval state bound to the owner, conversation,
-- exact preview or order, frozen snapshot, stage and stable idempotency key.
CREATE TYPE "ApprovalKind" AS ENUM ('ORDER', 'CANCELLATION');
CREATE TYPE "ApprovalState" AS ENUM (
  'AWAITING_APPROVAL',
  'AWAITING_SECOND_APPROVAL',
  'PLACED',
  'CANCELLATION_REQUESTED',
  'CANCELLED',
  'EXPIRED',
  'STALE',
  'FAILED'
);

CREATE TABLE "ChatApproval" (
  "id" UUID NOT NULL,
  "referenceHash" TEXT NOT NULL,
  "userId" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "kind" "ApprovalKind" NOT NULL,
  "state" "ApprovalState" NOT NULL DEFAULT 'AWAITING_APPROVAL',
  "previewId" UUID,
  "orderId" UUID,
  "confirmationId" VARCHAR(200),
  "idempotencyKey" VARCHAR(128),
  "secondApprovalId" UUID,
  "constraints" JSONB,
  "snapshot" JSONB NOT NULL,
  "orderSnapshot" JSONB,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "ChatApproval_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ChatApproval_kind_fields" CHECK (
    ("kind" = 'ORDER' AND "confirmationId" IS NOT NULL AND "idempotencyKey" IS NOT NULL AND "previewId" IS NOT NULL)
    OR ("kind" = 'CANCELLATION' AND "orderId" IS NOT NULL AND "confirmationId" IS NULL
        AND "idempotencyKey" IS NULL AND "previewId" IS NULL AND "secondApprovalId" IS NULL)
  )
);

CREATE UNIQUE INDEX "ChatApproval_referenceHash_key" ON "ChatApproval"("referenceHash");
CREATE UNIQUE INDEX "ChatApproval_id_userId_key" ON "ChatApproval"("id", "userId");
CREATE INDEX "ChatApproval_userId_state_idx" ON "ChatApproval"("userId", "state");
CREATE INDEX "ChatApproval_previewId_idx" ON "ChatApproval"("previewId");
CREATE INDEX "ChatApproval_orderId_idx" ON "ChatApproval"("orderId");

ALTER TABLE "ChatApproval" ADD CONSTRAINT "ChatApproval_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "ChatApproval" ADD CONSTRAINT "ChatApproval_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "ChatApproval" ADD CONSTRAINT "ChatApproval_previewId_fkey"
  FOREIGN KEY ("previewId") REFERENCES "OrderPreview"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
