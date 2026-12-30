-- Cart: one purchase of several offers of a platform, possibly of different sellers (additive).
CREATE TABLE "Cart" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "platformTag" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Cart_code_key" ON "Cart"("code");

CREATE TABLE "CartItem" (
  "cartId" TEXT NOT NULL,
  "offerId" TEXT NOT NULL,
  "affiliateCode" TEXT,
  "position" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CartItem_pkey" PRIMARY KEY ("cartId", "offerId")
);
CREATE INDEX "CartItem_offerId_idx" ON "CartItem"("offerId");
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Transaction" ADD COLUMN "cartId" TEXT;
ALTER TABLE "Charge" ADD COLUMN "cartId" TEXT;
CREATE INDEX "Transaction_cartId_idx" ON "Transaction"("cartId");
CREATE INDEX "Charge_cartId_idx" ON "Charge"("cartId");
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
