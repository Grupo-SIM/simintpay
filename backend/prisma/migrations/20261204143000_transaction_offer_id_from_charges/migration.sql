-- Plan 0023/0025: offer writers now store Transaction.offerId. Backfill the sales created
-- before that from the Charge that settled them (idempotent; only fills NULLs).
UPDATE "Transaction" t
SET "offerId" = c."offerId"
FROM "Charge" c
WHERE c."transactionId" = t."id"
  AND c."offerId" IS NOT NULL
  AND t."offerId" IS NULL;
