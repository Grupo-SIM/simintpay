-- Código de afiliado por escopo (plataforma '' e cada oferta), com unicidade dentro do escopo.
DROP INDEX "AffiliateCode_platformId_code_key";
CREATE UNIQUE INDEX "AffiliateCode_platformId_offerId_code_key" ON "AffiliateCode"("platformId", "offerId", code);

WITH offer_listed AS (
  SELECT DISTINCT p.id AS "platformId", a."productId" AS "offerId", (entry->>'userId') AS "userId"
  FROM "AffiliateAgreement" a
  JOIN "Offer" o ON o.id = a."productId"
  JOIN "Platform" p ON p.tag = o."platformTag"
  CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
  WHERE a.product = 'ofertas'
),
platform_listed AS (
  SELECT p.id AS "platformId", (entry->>'userId') AS "userId"
  FROM "AffiliateAgreement" a
  JOIN "Platform" p ON p.id = a."productId"
  CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
  WHERE a.product = 'plataformas'
  UNION
  SELECT id, "ownerUserId" FROM "Platform"
),
existing AS (
  SELECT "platformId", "userId", code FROM "AffiliateCode" WHERE "offerId" = ''
)
-- Cada oferta em que a pessoa consta ganha o código dela: o antigo, se ela é só de ofertas;
-- um código novo, se ela também é de plataforma ou dona (o dela fica na plataforma).
INSERT INTO "AffiliateCode" ("platformId", "userId", "offerId", code)
SELECT ol."platformId", ol."userId", ol."offerId",
  CASE WHEN pl."userId" IS NULL
    THEN COALESCE(e.code, substr(md5(random()::text || ol."userId" || ol."offerId"), 1, 12))
    ELSE substr(md5(random()::text || ol."userId" || ol."offerId"), 1, 12)
  END
FROM offer_listed ol
LEFT JOIN platform_listed pl ON pl."platformId" = ol."platformId" AND pl."userId" = ol."userId"
LEFT JOIN existing e ON e."platformId" = ol."platformId" AND e."userId" = ol."userId"
JOIN "User" u ON u.id = ol."userId" AND u."isActive" AND NOT u."isPurged" AND u."clientStatus" = 'APPROVED'
ON CONFLICT DO NOTHING;

-- Quem é só de ofertas deixa de ter código de plataforma.
DELETE FROM "AffiliateCode" c
USING (
  SELECT DISTINCT p.id AS "platformId", (entry->>'userId') AS "userId"
  FROM "AffiliateAgreement" a
  JOIN "Offer" o ON o.id = a."productId"
  JOIN "Platform" p ON p.tag = o."platformTag"
  CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
  WHERE a.product = 'ofertas'
) offer_only
WHERE c."platformId" = offer_only."platformId" AND c."userId" = offer_only."userId" AND c."offerId" = ''
  AND NOT EXISTS (
    SELECT 1 FROM (
      SELECT p.id AS "platformId", (entry->>'userId') AS "userId"
      FROM "AffiliateAgreement" a
      JOIN "Platform" p ON p.id = a."productId"
      CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
      WHERE a.product = 'plataformas'
      UNION
      SELECT id, "ownerUserId" FROM "Platform"
    ) pl
    WHERE pl."platformId" = c."platformId" AND pl."userId" = c."userId"
  );
