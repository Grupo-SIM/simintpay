-- Additive: per-row lease, backoff and terminal failure for the receipt outbox, plus a durable queue for the
-- legacy payment-confirmation notice. Existing receipts become immediately eligible (nextAttemptAt = now).
ALTER TABLE "EbookSettlementReceipt"
  ADD COLUMN "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "failedAt" TIMESTAMP(3);
CREATE INDEX "EbookSettlementReceipt_due_idx" ON "EbookSettlementReceipt" ("nextAttemptAt")
  WHERE "deliveredAt" IS NULL AND "failedAt" IS NULL;

CREATE TABLE "EbookPaymentNotification" (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3),
  "lastError" TEXT,
  "deliveredAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EbookPaymentNotification_due_idx" ON "EbookPaymentNotification" ("nextAttemptAt")
  WHERE "deliveredAt" IS NULL AND "failedAt" IS NULL;
