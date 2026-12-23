-- Aditiva: nível `coproducer` (e pixel pessoal por oferta de afiliado/coprodutor), pixel de oferta avulsa (sem plataforma) e revisão de remoção.
ALTER TABLE "PixelConfig" ALTER COLUMN "platformId" DROP NOT NULL;
ALTER TABLE "PixelConfig" DROP CONSTRAINT "PixelConfig_level_check";
ALTER TABLE "PixelConfig" DROP CONSTRAINT "PixelConfig_check";
ALTER TABLE "PixelConfig" ADD CONSTRAINT "PixelConfig_level_check"
  CHECK (level IN ('platform', 'offer', 'coproducer', 'affiliate'));
ALTER TABLE "PixelConfig" ADD CONSTRAINT "PixelConfig_check" CHECK (
  (level = 'platform' AND "platformId" IS NOT NULL AND "offerId" IS NULL AND "userId" IS NULL)
  OR (level = 'offer' AND "offerId" IS NOT NULL AND "userId" IS NULL)
  OR (level IN ('coproducer', 'affiliate') AND "platformId" IS NOT NULL AND "userId" IS NOT NULL)
);
-- Remover apaga o pixel e o token; a auditoria registra a remoção (sem token).
ALTER TABLE "PixelConfigRevision" ADD COLUMN "removed" boolean NOT NULL DEFAULT false;
