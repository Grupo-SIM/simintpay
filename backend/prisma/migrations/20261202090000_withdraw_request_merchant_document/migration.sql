-- CPF/CNPJ whose balance a withdrawal draws on, informed by the integrating platform.
ALTER TABLE "WithdrawRequest" ADD COLUMN "merchantDocument" VARCHAR(14);
CREATE INDEX "WithdrawRequest_userId_merchantDocument_idx" ON "WithdrawRequest"("userId", "merchantDocument");
