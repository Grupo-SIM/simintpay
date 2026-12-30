import { ConflictException } from '@nestjs/common';
import {
  Prisma,
  type Transaction,
  type TransactionStatus,
} from '@prisma/client';
import { allocateNet, hasAllocations, snapshotFrom } from './coproduction';
import { settleAffiliate } from '../affiliate/affiliate-settlement';
import { settleMarginAffiliate } from '../affiliate/margin-affiliate-settlement';
import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';
import { canonicalTransactionPlatformTag } from '../platform-core/transaction-platform';

type Allocation = {
  userId: string;
  amount: Prisma.Decimal;
  state: 'AVAILABLE' | 'LOCKED' | 'REVERSED';
  reversedAmount: Prisma.Decimal;
};

/** Status CAS is held by the caller. Allocation, every wallet and audits share its transaction. */
export async function settleCoproduction(
  tx: Prisma.TransactionClient,
  row: Transaction,
  status: TransactionStatus,
  source: string,
  /** Extra metadata of the owner share credit (Ebook order funding marker). */
  ownerMetadata?: Prisma.InputJsonObject,
): Promise<boolean> {
  const snapshot = snapshotFrom(row.financialSnapshot);
  if (!snapshot) return false;
  if (snapshot.ownerUserId !== row.userId || row.netAmount == null)
    throw new ConflictException(
      'Proprietário ou líquido incompatível com snapshot',
    );
  await settleAffiliate(tx, row, snapshot, status, source);
  await settleMarginAffiliate(tx, row, snapshot, status, source);
  // Affiliate-only sale: the owner is credited by the regular path (net minus the commission).
  if (!hasAllocations(snapshot)) return false;
  const target =
    status === 'COMPLETED'
      ? 'AVAILABLE'
      : status === 'IN_MEDIATION'
        ? 'LOCKED'
        : ['REFUNDED', 'CHARGEBACK'].includes(status)
          ? 'REVERSED'
          : null;
  if (!target) return true;
  let allocations = await tx.$queryRaw<
    Allocation[]
  >`SELECT "userId", amount, state, "reversedAmount" FROM "CoproductionAllocation" WHERE "transactionId" = ${row.id} ORDER BY "userId" FOR UPDATE`;
  if (!allocations.length) {
    if (row.status !== 'PENDING' && row.status !== 'DRAFT')
      throw new ConflictException('Distribuição original ausente');
    if (target !== 'AVAILABLE')
      throw new ConflictException('Cobrança ainda não creditada');
    // In a cart the owner of the transaction may own none of the lines.
    const shares = allocateNet(snapshot, row.netAmount).filter(
      (share) => !snapshot.lines || share.amount.gt(0),
    );
    for (const share of shares)
      await tx.$executeRaw`INSERT INTO "CoproductionAllocation" ("transactionId", "userId", amount, state) VALUES (${row.id}, ${share.userId}, ${share.amount}, 'REVERSED')`;
    allocations = shares.map((s) => ({
      ...s,
      state: 'REVERSED',
      reversedAmount: new Prisma.Decimal(0),
    }));
  }
  // Stable ordering prevents deadlocks between sales sharing several beneficiaries.
  for (const share of allocations) {
    if (share.state === target) continue;
    // Partial refunds already reverted part of the amount: only the remainder moves.
    const value = new Prisma.Decimal(share.amount).sub(share.reversedAmount);
    // Wallet balance includes reserved principal; availability subtracts lockedBalance once.
    const balanceDelta = (
      target === 'REVERSED' ? new Prisma.Decimal(0) : value
    ).sub(share.state === 'REVERSED' ? 0 : value);
    const lockedDelta = (
      target === 'LOCKED' ? value : new Prisma.Decimal(0)
    ).sub(share.state === 'LOCKED' ? value : 0);
    await applyWalletEntry(tx, {
      userId: share.userId,
      action: `COPRODUCTION_${status}`,
      source,
      // Ebook credits are always attributed to EBOOK (forward-only; other platforms keep the row's own tag).
      platformTag:
        canonicalTransactionPlatformTag(row.platformTag) === 'EBOOK'
          ? 'EBOOK'
          : row.platformTag,
      nature: 'COPRODUCTION',
      balanceDelta,
      lockedDelta,
      transactionId: row.id,
      metadata: {
        product: snapshot.product,
        productId: snapshot.productId,
        version: snapshot.version,
        ownerUserId: snapshot.ownerUserId,
        ...(share.userId === snapshot.ownerUserId ? ownerMetadata : {}),
      },
    });
    await tx.$executeRaw`UPDATE "CoproductionAllocation" SET state = ${target}::text, "reversedAmount" = CASE WHEN ${target}::text = 'REVERSED' THEN amount ELSE "reversedAmount" END WHERE "transactionId" = ${row.id} AND "userId" = ${share.userId}`;
  }
  return true;
}
