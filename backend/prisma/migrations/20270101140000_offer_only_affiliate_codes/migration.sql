-- Código de afiliado único por escopo: o afiliado só de ofertas usa o mesmo código em cada oferta.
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
),
-- Pessoas que só constam em ofertas (nem dono, nem lista da plataforma) e tinham código de plataforma.
offer_only AS (
  SELECT ol."platformId", ol."offerId", ol."userId"
  FROM offer_listed ol
  WHERE NOT EXISTS (SELECT 1 FROM platform_listed pl WHERE pl."platformId" = ol."platformId" AND pl."userId" = ol."userId")
    AND ol."userId" <> (SELECT p."ownerUserId" FROM "Platform" p WHERE p.id = ol."platformId")
    AND EXISTS (SELECT 1 FROM "AffiliateCode" c WHERE c."platformId" = ol."platformId" AND c."userId" = ol."userId" AND c."offerId" = '')
)
INSERT INTO "AffiliateCode" ("platformId", "userId", "offerId", code)
SELECT oo."platformId", oo."userId", oo."offerId", c.code
FROM offer_only oo
JOIN "AffiliateCode" c ON c."platformId" = oo."platformId" AND c."userId" = oo."userId" AND c."offerId" = ''
ON CONFLICT ("platformId", "userId", "offerId") DO UPDATE SET code = EXCLUDED.code;

DELETE FROM "AffiliateCode" c
USING (
  SELECT DISTINCT oo."platformId", oo."userId"
  FROM (
    SELECT DISTINCT p.id AS "platformId", (entry->>'userId') AS "userId"
    FROM "AffiliateAgreement" a
    JOIN "Offer" o ON o.id = a."productId"
    JOIN "Platform" p ON p.tag = o."platformTag"
    CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
    WHERE a.product = 'ofertas'
  ) oo
  WHERE NOT EXISTS (
      SELECT 1 FROM "AffiliateAgreement" pa
      JOIN "Platform" p ON p.id = pa."productId"
      CROSS JOIN LATERAL jsonb_array_elements(pa.affiliates) entry
      WHERE pa.product = 'plataformas' AND p.id = oo."platformId" AND (entry->>'userId') = oo."userId"
    )
    AND oo."userId" <> (SELECT p."ownerUserId" FROM "Platform" p WHERE p.id = oo."platformId")
) removed
WHERE c."platformId" = removed."platformId" AND c."userId" = removed."userId" AND c."offerId" = '';
