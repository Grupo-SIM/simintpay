-- Código de afiliado padrão do dono em cada plataforma que ainda não tem um (mesmo formato do servidor:
-- 8 caracteres base64url). Colisão com o índice único (platformId, code) é ignorada: a API cria o código
-- na primeira leitura do acordo.
INSERT INTO "AffiliateCode" ("platformId", "userId", code)
SELECT p.id, p."ownerUserId",
  translate(substr(encode(decode(md5(random()::text || clock_timestamp()::text || p.id), 'hex'), 'base64'), 1, 8), '+/', '-_')
FROM "Platform" p
WHERE NOT EXISTS (
  SELECT 1 FROM "AffiliateCode" c WHERE c."platformId" = p.id AND c."userId" = p."ownerUserId"
)
ON CONFLICT DO NOTHING;
