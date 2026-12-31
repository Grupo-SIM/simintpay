ALTER TABLE "CheckoutCart" ADD COLUMN "recoveryCouponCode" TEXT;

ALTER TABLE "RecoveryAllocation" ADD COLUMN "payerUserId" TEXT;
UPDATE "RecoveryAllocation" ra
SET "payerUserId" = t."userId"
FROM "Transaction" t
WHERE t."id" = ra."transactionId";
ALTER TABLE "RecoveryAllocation" ALTER COLUMN "payerUserId" SET NOT NULL;
ALTER TABLE "RecoveryAllocation" DROP CONSTRAINT "RecoveryAllocation_pkey";
ALTER TABLE "RecoveryAllocation" ADD CONSTRAINT "RecoveryAllocation_pkey" PRIMARY KEY ("transactionId", "payerUserId");
CREATE INDEX "RecoveryAllocation_payerUserId_idx" ON "RecoveryAllocation"("payerUserId");
