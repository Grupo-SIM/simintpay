-- Additive: approval time reported by the acquirer. Existing rows stay NULL (no backfill is invented).
ALTER TABLE "Transaction" ADD COLUMN "paidAt" TIMESTAMP(3);
