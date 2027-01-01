-- The resume link works until the sale is paid, and settlements look carts up by transaction.
DROP INDEX "CheckoutCart_tokenExpiresAt_idx";
ALTER TABLE "CheckoutCart" DROP COLUMN "tokenExpiresAt";
CREATE INDEX "CheckoutCart_transactionId_idx" ON "CheckoutCart"("transactionId");
