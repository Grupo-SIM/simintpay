-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "files" JSONB NOT NULL DEFAULT '[]',
    "emailBody" TEXT,
    "redirectUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferProduct" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "originalAmountCents" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfferProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferFunnelItem" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "originalAmountCents" INTEGER,
    "headline" TEXT,
    "countdownSeconds" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OfferFunnelItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Product_ownerUserId_idx" ON "Product"("ownerUserId");
CREATE INDEX "OfferProduct_productId_idx" ON "OfferProduct"("productId");
CREATE UNIQUE INDEX "OfferProduct_offerId_productId_key" ON "OfferProduct"("offerId", "productId");
CREATE INDEX "OfferFunnelItem_productId_idx" ON "OfferFunnelItem"("productId");
CREATE UNIQUE INDEX "OfferFunnelItem_offerId_productId_key" ON "OfferFunnelItem"("offerId", "productId");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OfferProduct" ADD CONSTRAINT "OfferProduct_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OfferProduct" ADD CONSTRAINT "OfferProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OfferFunnelItem" ADD CONSTRAINT "OfferFunnelItem_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OfferFunnelItem" ADD CONSTRAINT "OfferFunnelItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: one Product per existing Offer (same id, so the mapping is deterministic),
-- carrying the delivery data of `Offer.fulfillment`, and one OfferProduct at the current price.
INSERT INTO "Product" ("id", "ownerUserId", "name", "description", "imageUrl", "files", "emailBody", "redirectUrl", "isActive", "createdAt", "updatedAt")
SELECT o."id", o."ownerUserId", o."name", o."description",
       NULLIF(o."fulfillment"->>'imageUrl', ''),
       CASE WHEN jsonb_typeof(o."fulfillment"->'files') = 'array' THEN o."fulfillment"->'files' ELSE '[]'::jsonb END,
       NULLIF(o."fulfillment"->>'emailBody', ''),
       NULLIF(o."fulfillment"->>'redirectUrl', ''),
       o."isActive", o."createdAt", CURRENT_TIMESTAMP
FROM "Offer" o;

INSERT INTO "OfferProduct" ("id", "offerId", "productId", "amountCents", "position")
SELECT gen_random_uuid()::text, o."id", o."id", o."amountCents", 0
FROM "Offer" o;

-- Backfill: each `fulfillment.bumps` entry becomes a funnel item pointing at the product of the referenced offer.
INSERT INTO "OfferFunnelItem" ("id", "offerId", "productId", "role", "amountCents", "originalAmountCents", "headline", "countdownSeconds", "isActive", "position")
SELECT gen_random_uuid()::text, o."id", ref."id", b.item->>'role', ref."amountCents",
       NULLIF(b.item->>'originalAmountCents', '')::int,
       NULLIF(b.item->>'headline', ''),
       NULLIF(b.item->>'countdownSeconds', '')::int,
       COALESCE((b.item->>'isActive')::boolean, true),
       (b.ord - 1)::int
FROM "Offer" o
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(o."fulfillment"->'bumps') = 'array' THEN o."fulfillment"->'bumps' ELSE '[]'::jsonb END
) WITH ORDINALITY AS b(item, ord)
JOIN "Offer" ref ON ref."id" = b.item->>'offerId'
WHERE b.item->>'role' IN ('BUMP', 'UPSELL', 'DOWNSELL')
ON CONFLICT ("offerId", "productId") DO NOTHING;
