-- WithdrawRequest.platform is the canonical (upper-case) Platform.tag, like BalanceLog.platformTag.
UPDATE "WithdrawRequest" SET "platform" = upper("platform") WHERE "platform" IS NOT NULL AND "platform" <> upper("platform");
