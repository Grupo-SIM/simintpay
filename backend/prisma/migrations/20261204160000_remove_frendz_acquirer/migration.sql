-- Remove FRENDZ do enum "Acquirer" (a Frendz foi apagada do código; a DOM é a única adquirente).
-- Falha de propósito se ainda existir linha com FRENDZ (o cast para o novo tipo não converte o valor).

-- Catálogo: a linha FRENDZ foi semeada a partir do enum (FK ON DELETE RESTRICT protege referências).
DELETE FROM "AcquirerCatalogue" WHERE "code" = 'FRENDZ';

CREATE TYPE "Acquirer_new" AS ENUM ('DOM');

ALTER TABLE "Transaction" ALTER COLUMN "acquirer" DROP DEFAULT;
ALTER TABLE "Transaction" ALTER COLUMN "acquirer" TYPE "Acquirer_new" USING ("acquirer"::text::"Acquirer_new");
ALTER TABLE "Transaction" ALTER COLUMN "acquirer" SET DEFAULT 'DOM';

ALTER TABLE "WithdrawRequest" ALTER COLUMN "acquirer" DROP DEFAULT;
ALTER TABLE "WithdrawRequest" ALTER COLUMN "acquirer" TYPE "Acquirer_new" USING ("acquirer"::text::"Acquirer_new");
ALTER TABLE "WithdrawRequest" ALTER COLUMN "acquirer" SET DEFAULT 'DOM';

ALTER TABLE "BillingContract" ALTER COLUMN "acquirer" DROP DEFAULT;
ALTER TABLE "BillingContract" ALTER COLUMN "acquirer" TYPE "Acquirer_new" USING ("acquirer"::text::"Acquirer_new");
ALTER TABLE "BillingContract" ALTER COLUMN "acquirer" SET DEFAULT 'DOM';

ALTER TABLE "Platform" ALTER COLUMN "acquirer" DROP DEFAULT;
ALTER TABLE "Platform" ALTER COLUMN "acquirer" TYPE "Acquirer_new" USING ("acquirer"::text::"Acquirer_new");
ALTER TABLE "Platform" ALTER COLUMN "acquirer" SET DEFAULT 'DOM';

ALTER TABLE "PaymentIntegrationProfile" ALTER COLUMN "acquirer" DROP DEFAULT;
ALTER TABLE "PaymentIntegrationProfile" ALTER COLUMN "acquirer" TYPE "Acquirer_new" USING ("acquirer"::text::"Acquirer_new");
ALTER TABLE "PaymentIntegrationProfile" ALTER COLUMN "acquirer" SET DEFAULT 'DOM';

ALTER TABLE "PaymentAttempt" ALTER COLUMN "provider" TYPE "Acquirer_new" USING ("provider"::text::"Acquirer_new");

DROP TYPE "Acquirer";
ALTER TYPE "Acquirer_new" RENAME TO "Acquirer";
