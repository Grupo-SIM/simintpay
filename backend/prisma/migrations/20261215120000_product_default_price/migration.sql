-- AlterTable: default price of a product (0 = unset); offers and funnel items start from it.
ALTER TABLE "Product" ADD COLUMN "amountCents" INTEGER NOT NULL DEFAULT 0;

-- Backfill from the most recent price the product was sold at (offer item or funnel item).
UPDATE "Product" p
SET "amountCents" = COALESCE(
  (
    SELECT s."amountCents"
    FROM (
      SELECT "productId", "amountCents", "createdAt" FROM "OfferProduct"
      UNION ALL
      SELECT "productId", "amountCents", "createdAt" FROM "OfferFunnelItem"
    ) s
    WHERE s."productId" = p."id"
    ORDER BY s."createdAt" DESC
    LIMIT 1
  ),
  0
);
