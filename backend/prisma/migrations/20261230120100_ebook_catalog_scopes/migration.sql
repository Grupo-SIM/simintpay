-- EbookSim manages its sellers' products and offers here: allow it without a manual step.
-- Explicit scopes replace the defaults, so only an existing list is extended (idempotent).
UPDATE "PlatformIntegration" i
SET url = concat_ws(',', nullif(trim(i.url), ''), (
      SELECT string_agg(s.scope, ',' ORDER BY s.scope)
      FROM unnest(ARRAY['catalog:read', 'catalog:write']) AS s(scope)
      WHERE s.scope <> ALL (regexp_split_to_array(trim(coalesce(i.url, '')), '\s*,\s*'))
    )),
    "updatedAt" = now()
FROM "Platform" p
WHERE p.id = i."platformId" AND p.tag = 'EBOOK' AND i.key = 'INBOUND_OPERATIONS'
  AND NOT (regexp_split_to_array(trim(coalesce(i.url, '')), '\s*,\s*') @> ARRAY['catalog:read', 'catalog:write']);
