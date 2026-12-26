-- Aditiva: rastreio também para oferta avulsa (sem plataforma) e entregas por oferta.
ALTER TABLE "CheckoutTrackingContext" ALTER COLUMN "platformId" DROP NOT NULL;
ALTER TABLE "PixelEventOutbox" ALTER COLUMN "platformId" DROP NOT NULL;
ALTER TABLE "PixelEventOutbox" ADD COLUMN "offerId" text REFERENCES "Offer"(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "PixelEventOutbox_offerId_id_idx" ON "PixelEventOutbox"("offerId", id);
CREATE INDEX "PixelEventOutbox_transactionId_idx" ON "PixelEventOutbox"("transactionId");
