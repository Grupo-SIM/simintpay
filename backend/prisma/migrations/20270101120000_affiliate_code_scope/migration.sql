-- Código de afiliado por escopo: '' = plataforma; id da oferta = oferta. (additive nos dados existentes: viram plataforma)
ALTER TABLE "AffiliateCode" ADD COLUMN "offerId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AffiliateCode" DROP CONSTRAINT "AffiliateCode_pkey";
ALTER TABLE "AffiliateCode" ADD CONSTRAINT "AffiliateCode_pkey" PRIMARY KEY ("platformId", "userId", "offerId");
