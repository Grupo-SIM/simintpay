-- Open affiliation: people who joined the platform's programme on their own (additive).
ALTER TABLE "AffiliateCode" ADD COLUMN "openMember" boolean NOT NULL DEFAULT false;
