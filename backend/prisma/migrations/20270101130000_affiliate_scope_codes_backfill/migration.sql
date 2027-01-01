-- Códigos por escopo para os afiliados já listados antes da coluna offerId:
-- plataforma ('') para quem está no acordo da plataforma e código próprio para cada oferta
-- em que a pessoa consta na lista do acordo da oferta. Só cria o que falta.
WITH people AS (
  SELECT p.id AS "platformId", a."productId" AS "offerId", (entry->>'userId') AS "userId"
  FROM "AffiliateAgreement" a
  JOIN "Platform" p ON p.id = a."productId"
  CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
  WHERE a.product = 'plataformas'
  UNION
  SELECT p.id AS "platformId", a."productId" AS "offerId", (entry->>'userId') AS "userId"
  FROM "AffiliateAgreement" a
  JOIN "Offer" o ON o.id = a."productId"
  JOIN "Platform" p ON p.tag = o."platformTag"
  CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) entry
  WHERE a.product = 'ofertas' AND p."isActive"
)
INSERT INTO "AffiliateCode" ("platformId", "userId", "offerId", code)
SELECT DISTINCT ON (people."platformId", people."userId", people."offerId")
  people."platformId", people."userId", COALESCE(people."offerId", ''), substr(md5(random()::text || people."userId" || people."offerId"), 1, 10)
FROM people
JOIN "User" u ON u.id = people."userId" AND u."isActive" AND NOT u."isPurged" AND u."clientStatus" = 'APPROVED'
ORDER BY people."platformId", people."userId", people."offerId"
ON CONFLICT DO NOTHING;
