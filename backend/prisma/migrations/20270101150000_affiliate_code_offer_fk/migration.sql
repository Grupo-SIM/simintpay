-- "offerId" passa a ser referência real à oferta: nulo = código da plataforma (antes era '').
ALTER TABLE "AffiliateCode" DROP CONSTRAINT "AffiliateCode_pkey";
ALTER TABLE "AffiliateCode" ALTER COLUMN "offerId" DROP DEFAULT;
ALTER TABLE "AffiliateCode" ALTER COLUMN "offerId" DROP NOT NULL;
UPDATE "AffiliateCode" SET "offerId" = NULL WHERE "offerId" = '';
-- Oferta já excluída: o código dela não vale em lugar nenhum.
DELETE FROM "AffiliateCode" c
WHERE c."offerId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Offer" o WHERE o.id = c."offerId");

-- Chave primária não aceita nulo: id próprio, e a unicidade por escopo em índices.
ALTER TABLE "AffiliateCode" ADD COLUMN id TEXT NOT NULL DEFAULT gen_random_uuid()::text;
ALTER TABLE "AffiliateCode" ADD CONSTRAINT "AffiliateCode_pkey" PRIMARY KEY (id);
ALTER TABLE "AffiliateCode" ADD CONSTRAINT "AffiliateCode_offerId_fkey"
  FOREIGN KEY ("offerId") REFERENCES "Offer"(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "AffiliateCode_offerId_idx" ON "AffiliateCode"("offerId");
CREATE UNIQUE INDEX "AffiliateCode_platformId_userId_offerId_key" ON "AffiliateCode"("platformId", "userId", "offerId");
-- Nulos são distintos entre si em índice único: o escopo da plataforma tem os próprios.
CREATE UNIQUE INDEX "AffiliateCode_platform_user_key" ON "AffiliateCode"("platformId", "userId") WHERE "offerId" IS NULL;
CREATE UNIQUE INDEX "AffiliateCode_platform_code_key" ON "AffiliateCode"("platformId", code) WHERE "offerId" IS NULL;

-- A migration anterior apagou a mais. 1) Afiliado da margem da plataforma também é de plataforma:
-- recupera o código antigo, que foi copiado para as ofertas dele.
INSERT INTO "AffiliateCode" ("platformId", "userId", "offerId", code)
SELECT DISTINCT ON (c."platformId", c."userId") c."platformId", c."userId", NULL, c.code
FROM "AffiliateCode" c
JOIN "MarginAffiliateAgreement" m ON m.product = 'plataformas' AND m."productId" = c."platformId"
  AND m.affiliates @> jsonb_build_array(jsonb_build_object('userId', c."userId"))
WHERE c."offerId" IS NOT NULL
ORDER BY c."platformId", c."userId", c."createdAt"
ON CONFLICT DO NOTHING;

-- 2) Conta inativa ou não aprovada perdeu o código sem cópia: recupera o da última venda dela.
WITH missing AS (
  SELECT DISTINCT p.id AS "platformId", a."productId" AS "offerId", entry->>'userId' AS "userId"
  FROM "AffiliateAgreement" a
  JOIN "Offer" o ON o.id = a."productId"
  JOIN "Platform" p ON p.tag = o."platformTag"
  CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
  WHERE a.product = 'ofertas'
    AND EXISTS (SELECT 1 FROM "User" u WHERE u.id = entry->>'userId')
    AND NOT EXISTS (
      SELECT 1 FROM "AffiliateCode" c
      WHERE c."platformId" = p.id AND c."userId" = entry->>'userId'
        AND (c."offerId" IS NULL OR c."offerId" = a."productId")
    )
),
sold AS (
  SELECT DISTINCT ON (1, 2)
    t."financialSnapshot" #>> '{coproduction,affiliate,platformId}' AS "platformId",
    t."financialSnapshot" #>> '{coproduction,affiliate,userId}' AS "userId",
    t."financialSnapshot" #>> '{coproduction,affiliate,code}' AS code
  FROM "Transaction" t
  WHERE t."financialSnapshot" #>> '{coproduction,affiliate,userId}' IN (SELECT "userId" FROM missing)
  ORDER BY 1, 2, t."createdAt" DESC
)
INSERT INTO "AffiliateCode" ("platformId", "userId", "offerId", code)
SELECT m."platformId", m."userId", m."offerId", s.code
FROM missing m
JOIN sold s ON s."platformId" = m."platformId" AND s."userId" = m."userId"
WHERE s.code ~ '^[A-Za-z0-9_-]{3,40}$'
ON CONFLICT DO NOTHING;
