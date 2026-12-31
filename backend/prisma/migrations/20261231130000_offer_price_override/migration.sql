-- Preço da oferta diferente da soma dos itens (ex.: combo com desconto). Nulo = soma dos itens.
ALTER TABLE "Offer" ADD COLUMN "priceOverrideCents" INTEGER CHECK ("priceOverrideCents" IS NULL OR "priceOverrideCents" >= 1);
