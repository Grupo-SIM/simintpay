-- Additive: part of each allocation already reverted by partial refunds. Existing rows start at 0.
ALTER TABLE "CoproductionAllocation" ADD COLUMN "reversedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "AffiliateAllocation" ADD COLUMN "reversedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "MarginAffiliateAllocation" ADD COLUMN "reversedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
