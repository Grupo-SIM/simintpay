-- Legacy platform aliases kept writing the lower-case tag after 20261129120000: normalize those rows too.
UPDATE "WithdrawRequest" SET "platform" = upper("platform") WHERE "platform" IS NOT NULL AND "platform" <> upper("platform");
