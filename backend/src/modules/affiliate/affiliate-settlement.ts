import { ConflictException } from '@nestjs/common';
import {
  Prisma,
  type Transaction,
  type TransactionStatus,
} from '@prisma/client';
import {
  affiliateShares,
  sumByUser,
  type Snapshot,
} from '../coproduction/coproduction';
import { canonicalTransactionPlatformTag } from '../platform-core/transaction-platform';
import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';

type Allocation = {
  userId: string;
  amount: Prisma.Decimal;
  state: 'AVAILABLE' | 'LOCKED' | 'REVERSED';
  reversedAmount: Prisma.Decimal;
};

/**
 * Status CAS is held by the caller. Idempotent per (transactionId, userId): a replay of the same
 * status finds the allocation already in the target state. Reversals use the stored amount.
 */
export async function settleAffiliate(
  tx: Prisma.TransactionClient,
  row: Transaction,
  snapshot: Snapshot,
  status: TransactionStatus,
  source: string,
): Promise<void> {
  const target =
    status === 'COMPLETED'
      ? 'AVAILABLE'
      : status === 'IN_MEDIATION'
        ? 'LOCKED'
        : ['REFUNDED', 'CHARGEBACK'].includes(status)
          ? 'REVERSED'
          : null;
  if (!target) return;
  let allocations = await tx.$queryRaw<
    Allocation[]
  >`SELECT "userId", amount, state, "reversedAmount" FROM "AffiliateAllocation" WHERE "transactionId" = ${row.id} ORDER BY "userId" FOR UPDATE`;
  if (!allocations.length) {
    if (row.netAmount == null) return;
    const shares = sumByUser(affiliateShares(snapshot, row.netAmount));
    if (!shares.length) return;
    if (row.status !== 'PENDING' && row.status !== 'DRAFT')
      throw new ConflictException('Comissão original ausente');
    if (target !== 'AVAILABLE')
      throw new ConflictException('Cobrança ainda não creditada');
    for (const share of shares)
      await tx.$executeRaw`INSERT INTO "AffiliateAllocation" ("transactionId", "userId", amount, state, "isRenewal") VALUES (${row.id}, ${share.userId}, ${share.amount}, 'REVERSED', ${share.isRenewal})`;
    allocations = shares.map((share) => ({
      userId: share.userId,
      amount: share.amount,
      state: 'REVERSED',
      reversedAmount: new Prisma.Decimal(0),
    }));
  }
  for (const share of allocations) {
    if (share.state === target) continue;
    // Partial refunds already reverted part of the amount: only the remainder moves.
    const value = new Prisma.Decimal(share.amount).sub(share.reversedAmount);
    const balanceDelta = (
      target === 'REVERSED' ? new Prisma.Decimal(0) : value
    ).sub(share.state === 'REVERSED' ? 0 : value);
    const lockedDelta = (
      target === 'LOCKED' ? value : new Prisma.Decimal(0)
    ).sub(share.state === 'LOCKED' ? value : 0);
    await applyWalletEntry(tx, {
      userId: share.userId,
      action: `AFFILIATE_${status}`,
      source,
      platformTag:
        canonicalTransactionPlatformTag(row.platformTag) === 'EBOOK'
          ? 'EBOOK'
          : row.platformTag,
      nature: 'AFFILIATE',
      balanceDelta,
      lockedDelta,
      transactionId: row.id,
      metadata: {
        ownerUserId: snapshot.ownerUserId,
        productId: snapshot.productId,
        platformId:
          (
            snapshot.affiliate ??
            snapshot.lines?.find((l) => l.affiliate)?.affiliate
          )?.platformId ?? null,
      },
    });
    await tx.$executeRaw`UPDATE "AffiliateAllocation" SET state = ${target}::text, "reversedAmount" = CASE WHEN ${target}::text = 'REVERSED' THEN amount ELSE "reversedAmount" END WHERE "transactionId" = ${row.id} AND "userId" = ${share.userId}`;
  }
}
