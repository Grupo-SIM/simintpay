-- Aditiva: rastreio Meta do checkout (configuração por plataforma, contexto da cobrança e fila da CAPI).
ALTER TABLE "Platform" ADD COLUMN "checkoutTracking" jsonb;
CREATE TABLE "CheckoutTrackingContext" (
  "transactionId" text PRIMARY KEY REFERENCES "Transaction"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "platformId" text NOT NULL REFERENCES "Platform"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "clientIp" text,
  "clientUserAgent" text,
  consent text CHECK (consent IN ('granted', 'rejected')),
  "isTest" boolean NOT NULL DEFAULT false,
  "contentId" text,
  "seenStatus" text,
  "closedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CheckoutTrackingContext_closedAt_createdAt_idx" ON "CheckoutTrackingContext"("closedAt", "createdAt");
CREATE INDEX "CheckoutTrackingContext_createdAt_idx" ON "CheckoutTrackingContext"("createdAt");
CREATE TABLE "PixelEventOutbox" (
  id bigserial PRIMARY KEY,
  "eventId" text NOT NULL,
  "eventName" text NOT NULL,
  "pixelId" text NOT NULL,
  "scopeKey" text NOT NULL,
  level text NOT NULL,
  "platformId" text NOT NULL REFERENCES "Platform"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "transactionId" text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed', 'cancelled', 'test', 'no_consent')),
  payload jsonb,
  attempts integer NOT NULL DEFAULT 0,
  "eventAt" timestamp(3) NOT NULL,
  "nextAttemptAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deliveredAt" timestamp(3),
  "lastError" text,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PixelEventOutbox_eventId_eventName_pixelId_key" ON "PixelEventOutbox"("eventId", "eventName", "pixelId");
CREATE INDEX "PixelEventOutbox_status_nextAttemptAt_idx" ON "PixelEventOutbox"(status, "nextAttemptAt");
CREATE INDEX "PixelEventOutbox_platformId_id_idx" ON "PixelEventOutbox"("platformId", id);
CREATE INDEX "PixelEventOutbox_createdAt_idx" ON "PixelEventOutbox"("createdAt");
