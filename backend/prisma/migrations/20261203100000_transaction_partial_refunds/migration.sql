-- Partial refunds reported by the acquirer. Existing rows keep 0: historical full refunds stay on status.
ALTER TABLE "Transaction"
  ADD COLUMN "refundedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "refundedNetAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "AffiliateCommission" ADD COLUMN "reversedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE "TransactionRefund" (
  "id" TEXT NOT NULL,
  "transactionId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "netAmount" DECIMAL(12,2) NOT NULL,
  "totalRefunded" DECIMAL(12,2) NOT NULL,
  "source" TEXT NOT NULL,
  "externalRef" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransactionRefund_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TransactionRefund_transactionId_externalRef_key" ON "TransactionRefund"("transactionId", "externalRef");
CREATE UNIQUE INDEX "TransactionRefund_transactionId_sequence_key" ON "TransactionRefund"("transactionId", "sequence");

ALTER TABLE "TransactionRefund" ADD CONSTRAINT "TransactionRefund_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
