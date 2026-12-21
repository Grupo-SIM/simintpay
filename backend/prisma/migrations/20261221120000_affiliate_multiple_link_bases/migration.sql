ALTER TABLE "AffiliateAgreement"
  ADD COLUMN "linkBaseUrls" jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof("linkBaseUrls") = 'array' AND jsonb_array_length("linkBaseUrls") <= 10);
ALTER TABLE "AffiliateAgreementRevision"
  ADD COLUMN "linkBaseUrls" jsonb NOT NULL DEFAULT '[]';
UPDATE "AffiliateAgreement" SET "linkBaseUrls" = jsonb_build_array("linkBaseUrl") WHERE "linkBaseUrl" IS NOT NULL;
UPDATE "AffiliateAgreementRevision" SET "linkBaseUrls" = jsonb_build_array("linkBaseUrl") WHERE "linkBaseUrl" IS NOT NULL;
-- Dropping the column also drops the CHECK (product = 'plataformas' OR "linkBaseUrl" IS NULL).
ALTER TABLE "AffiliateAgreement" DROP COLUMN "linkBaseUrl";
ALTER TABLE "AffiliateAgreementRevision" DROP COLUMN "linkBaseUrl";
ALTER TABLE "AffiliateAgreement"
  ADD CONSTRAINT "AffiliateAgreement_linkBaseUrls_platform_only"
  CHECK (product = 'plataformas' OR "linkBaseUrls" = '[]'::jsonb);
