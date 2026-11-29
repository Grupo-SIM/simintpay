-- Adds missing foreign keys. Orphans in nullable columns are nulled; orphans in required columns abort the migration so they can be fixed by hand.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Cobranca" WHERE "createdByUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "Cobranca"."createdByUserId")) THEN
    RAISE EXCEPTION 'Orphan rows in "Cobranca"."createdByUserId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "AdminAccessLog" WHERE "adminId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "AdminAccessLog"."adminId")) THEN
    RAISE EXCEPTION 'Orphan rows in "AdminAccessLog"."adminId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "AdminAccessLog" WHERE "targetUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "AdminAccessLog"."targetUserId")) THEN
    RAISE EXCEPTION 'Orphan rows in "AdminAccessLog"."targetUserId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

UPDATE "BalanceLog" SET "transactionId" = NULL WHERE "transactionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Transaction" r WHERE r."id" = "BalanceLog"."transactionId");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "UserSettings" WHERE "userId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "UserSettings"."userId")) THEN
    RAISE EXCEPTION 'Orphan rows in "UserSettings"."userId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

UPDATE "Lead" SET "approvedUserId" = NULL WHERE "approvedUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "Lead"."approvedUserId");

UPDATE "VoucherUsage" SET "transactionId" = NULL WHERE "transactionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Transaction" r WHERE r."id" = "VoucherUsage"."transactionId");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "AffiliateCommission" WHERE "transactionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Transaction" r WHERE r."id" = "AffiliateCommission"."transactionId")) THEN
    RAISE EXCEPTION 'Orphan rows in "AffiliateCommission"."transactionId" (no matching "Transaction"): fix them before adding the foreign key';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "FinancialPolicyRevision" WHERE "actorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "FinancialPolicyRevision"."actorId")) THEN
    RAISE EXCEPTION 'Orphan rows in "FinancialPolicyRevision"."actorId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

UPDATE "AcquirerWithdrawalFee" SET "actorId" = NULL WHERE "actorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "AcquirerWithdrawalFee"."actorId");

UPDATE "AcquirerWithdrawal" SET "balanceLogId" = NULL WHERE "balanceLogId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BalanceLog" r WHERE r."id" = "AcquirerWithdrawal"."balanceLogId");

UPDATE "AcquirerWithdrawal" SET "actorId" = NULL WHERE "actorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "AcquirerWithdrawal"."actorId");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "CashbackGrant" WHERE "transactionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Transaction" r WHERE r."id" = "CashbackGrant"."transactionId")) THEN
    RAISE EXCEPTION 'Orphan rows in "CashbackGrant"."transactionId" (no matching "Transaction"): fix them before adding the foreign key';
  END IF;
END $$;

UPDATE "AcquirerFeeSchedule" SET "actorId" = NULL WHERE "actorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "AcquirerFeeSchedule"."actorId");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Offer" WHERE "createdByUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "Offer"."createdByUserId")) THEN
    RAISE EXCEPTION 'Orphan rows in "Offer"."createdByUserId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Charge" WHERE "ownerUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "Charge"."ownerUserId")) THEN
    RAISE EXCEPTION 'Orphan rows in "Charge"."ownerUserId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfferAccess" WHERE "ownerUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "OfferAccess"."ownerUserId")) THEN
    RAISE EXCEPTION 'Orphan rows in "OfferAccess"."ownerUserId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;

UPDATE "OfferAccess" SET "lastChargeId" = NULL WHERE "lastChargeId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Charge" r WHERE r."id" = "OfferAccess"."lastChargeId");

UPDATE "OfferAccess" SET "lastTransactionId" = NULL WHERE "lastTransactionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Transaction" r WHERE r."id" = "OfferAccess"."lastTransactionId");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfferAccessEvent" WHERE "accessId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "OfferAccess" r WHERE r."id" = "OfferAccessEvent"."accessId")) THEN
    RAISE EXCEPTION 'Orphan rows in "OfferAccessEvent"."accessId" (no matching "OfferAccess"): fix them before adding the foreign key';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "StoredCard" WHERE "ownerUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" r WHERE r."id" = "StoredCard"."ownerUserId")) THEN
    RAISE EXCEPTION 'Orphan rows in "StoredCard"."ownerUserId" (no matching "User"): fix them before adding the foreign key';
  END IF;
END $$;


-- AddForeignKey
ALTER TABLE "Cobranca" ADD CONSTRAINT "Cobranca_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAccessLog" ADD CONSTRAINT "AdminAccessLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAccessLog" ADD CONSTRAINT "AdminAccessLog_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceLog" ADD CONSTRAINT "BalanceLog_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_approvedUserId_fkey" FOREIGN KEY ("approvedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoucherUsage" ADD CONSTRAINT "VoucherUsage_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffiliateCommission" ADD CONSTRAINT "AffiliateCommission_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialPolicyRevision" ADD CONSTRAINT "FinancialPolicyRevision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcquirerWithdrawalFee" ADD CONSTRAINT "AcquirerWithdrawalFee_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcquirerWithdrawal" ADD CONSTRAINT "AcquirerWithdrawal_balanceLogId_fkey" FOREIGN KEY ("balanceLogId") REFERENCES "BalanceLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcquirerWithdrawal" ADD CONSTRAINT "AcquirerWithdrawal_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashbackGrant" ADD CONSTRAINT "CashbackGrant_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcquirerFeeSchedule" ADD CONSTRAINT "AcquirerFeeSchedule_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferAccess" ADD CONSTRAINT "OfferAccess_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferAccess" ADD CONSTRAINT "OfferAccess_lastChargeId_fkey" FOREIGN KEY ("lastChargeId") REFERENCES "Charge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferAccess" ADD CONSTRAINT "OfferAccess_lastTransactionId_fkey" FOREIGN KEY ("lastTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfferAccessEvent" ADD CONSTRAINT "OfferAccessEvent_accessId_fkey" FOREIGN KEY ("accessId") REFERENCES "OfferAccess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredCard" ADD CONSTRAINT "StoredCard_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
