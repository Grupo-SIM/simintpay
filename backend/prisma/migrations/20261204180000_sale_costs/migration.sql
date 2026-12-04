-- Arbitrary named costs per offer (versioned by createdAt/removedAt) and per sale (reported by the platform).
CREATE TABLE "OfferCost" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "OfferCost_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TransactionCost" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TransactionCost_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OfferCost_offerId_createdAt_idx" ON "OfferCost"("offerId", "createdAt");
CREATE INDEX "TransactionCost_transactionId_idx" ON "TransactionCost"("transactionId");

ALTER TABLE "OfferCost" ADD CONSTRAINT "OfferCost_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TransactionCost" ADD CONSTRAINT "TransactionCost_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
