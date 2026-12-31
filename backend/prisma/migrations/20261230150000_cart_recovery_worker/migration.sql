ALTER TABLE "CheckoutCart" ADD COLUMN "resumeToken" TEXT;
CREATE UNIQUE INDEX "CheckoutCart_resumeToken_key" ON "CheckoutCart"("resumeToken");
CREATE UNIQUE INDEX "RecoveryMessage_externalId_key" ON "RecoveryMessage"("externalId");
