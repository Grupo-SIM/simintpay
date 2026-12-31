-- Cart recovery: settings, WhatsApp channel, checkout carts, sequences, opt-out and recovery share.

CREATE TABLE "CartRecoverySettings" (
  "id" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "enabled" BOOLEAN,
  "autoContact" BOOLEAN,
  "recoveryShareBps" INTEGER,
  "step1Minutes" INTEGER,
  "step2Minutes" INTEGER,
  "step3Minutes" INTEGER,
  "declinedStep1Minutes" INTEGER,
  "windowStartHour" INTEGER,
  "windowEndHour" INTEGER,
  "minAmountCents" INTEGER,
  "controlGroupPercent" INTEGER,
  "couponEnabled" BOOLEAN,
  "maxDiscountPercent" INTEGER,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CartRecoverySettings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CartRecoverySettings_scopeKey_key" ON "CartRecoverySettings"("scopeKey");

CREATE TABLE "CartRecoveryChannel" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "phoneNumber" TEXT NOT NULL,
  "session" TEXT NOT NULL DEFAULT 'default',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CartRecoveryChannel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CheckoutCart" (
  "id" TEXT NOT NULL,
  "offerId" TEXT,
  "cartId" TEXT,
  "platformTag" TEXT,
  "sellerUserId" TEXT NOT NULL,
  "customerName" TEXT,
  "customerEmail" TEXT,
  "customerPhone" TEXT NOT NULL,
  "customerDocument" TEXT,
  "step" TEXT NOT NULL DEFAULT 'FORM',
  "items" JSONB NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "affiliateCode" TEXT,
  "voucherCode" TEXT,
  "bumpCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "method" TEXT,
  "tracking" JSONB,
  "chargeId" TEXT,
  "transactionId" TEXT,
  "recoveredTransactionId" TEXT,
  "tokenHash" TEXT NOT NULL,
  "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
  "contactedAt" TIMESTAMP(3),
  "recoveredAt" TIMESTAMP(3),
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CheckoutCart_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CheckoutCart_tokenHash_key" ON "CheckoutCart"("tokenHash");
CREATE INDEX "CheckoutCart_sellerUserId_customerPhone_idx" ON "CheckoutCart"("sellerUserId", "customerPhone");
CREATE INDEX "CheckoutCart_platformTag_idx" ON "CheckoutCart"("platformTag");
CREATE INDEX "CheckoutCart_offerId_idx" ON "CheckoutCart"("offerId");
CREATE INDEX "CheckoutCart_tokenExpiresAt_idx" ON "CheckoutCart"("tokenExpiresAt");

CREATE TABLE "RecoverySequence" (
  "id" TEXT NOT NULL,
  "cartId" TEXT NOT NULL,
  "sellerUserId" TEXT NOT NULL,
  "platformTag" TEXT,
  "state" TEXT NOT NULL DEFAULT 'WAITING',
  "nextStep" INTEGER NOT NULL DEFAULT 1,
  "nextStepAt" TIMESTAMP(3),
  "isControl" BOOLEAN NOT NULL DEFAULT false,
  "recoveryShareBps" INTEGER,
  "beneficiaryUserId" TEXT,
  "autoContact" BOOLEAN NOT NULL DEFAULT true,
  "endedReason" TEXT,
  "lastInboundAt" TIMESTAMP(3),
  "lastOutboundAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RecoverySequence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RecoverySequence_state_nextStepAt_idx" ON "RecoverySequence"("state", "nextStepAt");
CREATE INDEX "RecoverySequence_sellerUserId_idx" ON "RecoverySequence"("sellerUserId");
CREATE INDEX "RecoverySequence_cartId_idx" ON "RecoverySequence"("cartId");
ALTER TABLE "RecoverySequence" ADD CONSTRAINT "RecoverySequence_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "CheckoutCart"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RecoveryMessage" (
  "id" TEXT NOT NULL,
  "sequenceId" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "step" INTEGER,
  "body" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "externalId" TEXT,
  "error" TEXT,
  "sentAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecoveryMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RecoveryMessage_sequenceId_direction_step_key" ON "RecoveryMessage"("sequenceId", "direction", "step");
CREATE INDEX "RecoveryMessage_sequenceId_idx" ON "RecoveryMessage"("sequenceId");
ALTER TABLE "RecoveryMessage" ADD CONSTRAINT "RecoveryMessage_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "RecoverySequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ContactOptOut" (
  "id" TEXT NOT NULL,
  "phoneHash" TEXT NOT NULL,
  "origin" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContactOptOut_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactOptOut_phoneHash_key" ON "ContactOptOut"("phoneHash");

CREATE TABLE "RecoveryAllocation" (
  "transactionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "state" TEXT NOT NULL,
  "reversedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "shareBps" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecoveryAllocation_pkey" PRIMARY KEY ("transactionId")
);
CREATE INDEX "RecoveryAllocation_userId_idx" ON "RecoveryAllocation"("userId");
CREATE INDEX "RecoveryAllocation_state_idx" ON "RecoveryAllocation"("state");
ALTER TABLE "RecoveryAllocation" ADD CONSTRAINT "RecoveryAllocation_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecoveryAllocation" ADD CONSTRAINT "RecoveryAllocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
