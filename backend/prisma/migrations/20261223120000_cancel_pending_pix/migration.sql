-- A pending PIX cancelled by the integrator: a later payment of its QR code is refunded.
ALTER TABLE "Transaction" ADD COLUMN "canceledAt" TIMESTAMP(3),
ADD COLUMN "cancelRefundAt" TIMESTAMP(3);
CREATE INDEX "Transaction_canceledAt_idx" ON "Transaction"("canceledAt") WHERE "canceledAt" IS NOT NULL AND "cancelRefundAt" IS NULL;
