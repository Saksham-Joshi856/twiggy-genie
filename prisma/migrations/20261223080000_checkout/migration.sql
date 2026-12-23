-- Earlier rows lack the terms shown to the customer. Leave them unusable for placement.
ALTER TABLE "OrderPreview"
    ADD COLUMN "snapshot" JSONB,
    ADD COLUMN "idempotencyKeyHash" TEXT,
    ADD COLUMN "secondApprovalId" UUID,
    ADD CONSTRAINT "OrderPreview_terms" CHECK (
      "snapshot" IS NULL OR (
        jsonb_typeof("snapshot") = 'object' AND
        ("idempotencyKeyHash" IS NOT NULL) = ("confirmationsCompleted" > 0) AND
        ("secondApprovalId" IS NOT NULL) = ("confirmationsNeeded" = 2 AND "confirmationsCompleted" > 0)
      )
    );

CREATE UNIQUE INDEX "OrderPreview_userId_idempotencyKeyHash_key"
    ON "OrderPreview"("userId", "idempotencyKeyHash");
