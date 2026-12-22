-- Aditiva: pixels Meta por plataforma, oferta e afiliado (token da CAPI cifrado).
CREATE TABLE "PixelConfig" (
  "scopeKey" text PRIMARY KEY,
  level text NOT NULL CHECK (level IN ('platform', 'offer', 'affiliate')),
  "platformId" text NOT NULL REFERENCES "Platform"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "offerId" text REFERENCES "Offer"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" text REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "pixelId" text NOT NULL CHECK ("pixelId" ~ '^[0-9]{5,25}$'),
  "tokenCipher" text NOT NULL,
  "tokenHint" text NOT NULL,
  "isActive" boolean NOT NULL DEFAULT true,
  version integer NOT NULL CHECK (version >= 1),
  "actorId" text NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (level = 'platform' AND "offerId" IS NULL AND "userId" IS NULL)
    OR (level = 'offer' AND "offerId" IS NOT NULL AND "userId" IS NULL)
    OR (level = 'affiliate' AND "offerId" IS NULL AND "userId" IS NOT NULL)
  )
);
CREATE INDEX "PixelConfig_platformId_level_idx" ON "PixelConfig"("platformId", level);
CREATE INDEX "PixelConfig_userId_idx" ON "PixelConfig"("userId");
CREATE TABLE "PixelConfigRevision" (
  "scopeKey" text NOT NULL,
  version integer NOT NULL,
  level text NOT NULL,
  "pixelId" text NOT NULL,
  "tokenHint" text NOT NULL,
  "tokenChanged" boolean NOT NULL,
  "isActive" boolean NOT NULL,
  "actorId" text NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("scopeKey", version)
);
