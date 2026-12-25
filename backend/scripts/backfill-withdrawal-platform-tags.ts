/**
 * Plan 0028: tags the WITHDRAW_* logs written before general withdrawals were distributed.
 * Read-only: bun --env-file=.env scripts/backfill-withdrawal-platform-tags.ts
 * Write:     ... --apply --confirm-host=<hostname>
 * Only `platformTag` and `metadata` change; amounts and the wallet are untouched. A user is tagged only when a
 * single bucket holds balance and covers every untagged withdrawal; anything else is reported for manual review.
 * Remote/shared operations require separate explicit authorization.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  WALLET_UNIDENTIFIED_KEY,
  walletUserBuckets,
} from '../src/application/services/wallet-balance-report';
import { lockWalletLedger } from '../src/modules/wallet-ledger/wallet-ledger';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const host = new URL(url).hostname;
const apply = process.argv.includes('--apply');
if (apply && !process.argv.includes(`--confirm-host=${host}`))
  throw new Error(`--apply needs --confirm-host=${host}`);
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});

async function backfillUser(tx: Prisma.TransactionClient, userId: string) {
  // Serialize with the production wallet writers before reading the buckets.
  await lockWalletLedger(tx, userId);
  const logs = (
    await tx.balanceLog.findMany({
      where: {
        userId,
        action: { startsWith: 'WITHDRAW_' },
        platformTag: null,
      },
      orderBy: { createdAt: 'asc' },
    })
  ).filter(
    (log) => !(log.metadata as { allocation?: string } | null)?.allocation,
  );
  if (!logs.length) return;
  // Net effect of the untagged logs: what is missing from the buckets (approved debits plus open reservations).
  const missing = logs.reduce(
    (sum, log) => sum.plus(log.lockedDelta).minus(log.balanceDelta),
    new Prisma.Decimal(0),
  );
  const positive = (await walletUserBuckets(tx, userId)).filter(
    (bucket) => bucket.availableCents > 0,
  );
  const [bucket] = positive;
  const summary = `user=${userId} logs=${logs.length} amount=${missing.toFixed(2)}`;
  if (positive.length !== 1 || missing.mul(100).gt(bucket.availableCents)) {
    console.log(`SKIP ${summary} buckets=${positive.length}: manual review`);
    return;
  }
  const unidentified = bucket.key === WALLET_UNIDENTIFIED_KEY;
  console.log(`${apply ? 'TAG' : 'WOULD TAG'} ${summary} -> ${bucket.name}`);
  if (!apply) return;
  for (const log of logs)
    await tx.balanceLog.update({
      where: { id: log.id },
      data: {
        platformTag: unidentified ? null : bucket.key,
        metadata: {
          ...(log.metadata as Prisma.JsonObject | null),
          ...(unidentified ? { allocation: 'unidentified' } : {}),
          backfill: 'plan-0028',
        },
      },
    });
}

async function main() {
  console.log(`database host: ${host} (${apply ? 'APPLY' : 'read-only'})`);
  const users = await db.balanceLog.findMany({
    where: { action: { startsWith: 'WITHDRAW_' }, platformTag: null },
    distinct: ['userId'],
    select: { userId: true },
  });
  for (const { userId } of users)
    await db.$transaction((tx) => backfillUser(tx, userId), {
      timeout: 60_000,
    });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
