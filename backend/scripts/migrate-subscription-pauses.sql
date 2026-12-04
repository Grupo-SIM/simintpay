-- Plan 0023/0025: carry the legacy "SubscriptionPause" rows (DOM subscriptions paused through
-- the old /assinantes routes) over to BillingContract (status PAUSED, pausedAt, pausedRemainingDays).
--
-- Idempotent and safe to run twice: only contracts still ACTIVE/PAST_DUE are touched, and the
-- script does nothing when the legacy table is gone (already dropped by
-- 20261121090000_drop_legacy_product_tables) or was renamed to "SubscriptionPause_legacy".
-- A pause matches a contract by "BillingContract"."externalSubscriptionId" = "domSubscriptionId";
-- pauses without a matching contract are only reported (NOTICE), never invented.
--
-- Default is a dry run (ROLLBACK). Apply only with:  psql -v finish=COMMIT -f migrate-subscription-pauses.sql
-- Never run this file against a remote database without the owner's explicit go-ahead.
\if :{?finish}
\else
\set finish ROLLBACK
\endif

BEGIN;

DO $$
DECLARE
  src regclass := coalesce(
    to_regclass('public."SubscriptionPause_legacy"'),
    to_regclass('public."SubscriptionPause"')
  );
  total bigint;
  migrated bigint;
  unmatched bigint;
BEGIN
  IF src IS NULL THEN
    RAISE NOTICE 'No SubscriptionPause table: nothing to migrate.';
    RETURN;
  END IF;

  EXECUTE format('SELECT count(*) FROM %s', src) INTO total;

  EXECUTE format($q$
    WITH moved AS (
      UPDATE "BillingContract" c
         SET "status" = 'PAUSED',
             "pausedAt" = p."pausedAt",
             "pausedRemainingDays" = p."remainingDays",
             "nextChargeAt" = NULL,
             "version" = c."version" + 1,
             "updatedAt" = now()
        FROM %s p
       WHERE c."externalSubscriptionId" = p."domSubscriptionId"
         AND c."status" IN ('ACTIVE', 'PAST_DUE')
         AND p."remainingDays" > 0
      RETURNING c."id"
    )
    SELECT count(*) FROM moved
  $q$, src) INTO migrated;

  EXECUTE format($q$
    SELECT count(*) FROM %s p
     WHERE NOT EXISTS (
       SELECT 1 FROM "BillingContract" c
        WHERE c."externalSubscriptionId" = p."domSubscriptionId" AND c."status" = 'PAUSED'
     )
  $q$, src) INTO unmatched;

  RAISE NOTICE '% legacy pause(s): % migrated now, % without a PAUSED contract', total, migrated, unmatched;
END $$;

:finish;
