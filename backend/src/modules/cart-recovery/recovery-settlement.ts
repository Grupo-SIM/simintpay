import { ConflictException } from '@nestjs/common';
import {
  Prisma,
  type Transaction,
  type TransactionStatus,
} from '@prisma/client';
import { coproductionOwnerNet } from '../coproduction/coproduction';
import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';

type RecoveryAllocationRow = {
  userId: string;
  amount: Prisma.Decimal;
  state: 'AVAILABLE' | 'LOCKED' | 'REVERSED';
  reversedAmount: Prisma.Decimal;
};

/** Share of a recovered sale kept by the SimIntPay admin, floored to the cent. */
export function recoveryShareAmount(
  sellerNet: Prisma.Decimal,
  shareBps: number,
): Prisma.Decimal {
  if (shareBps <= 0) return new Prisma.Decimal(0);
  return sellerNet
    .mul(shareBps)
    .div(10000)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
}

async function recoveryAllocationTerms(
  tx: Prisma.TransactionClient,
  row: Transaction,
): Promise<{ userId: string; shareBps: number } | null> {
  const cart = await tx.checkoutCart.findFirst({
    where: {
      OR: [{ transactionId: row.id }, { recoveredTransactionId: row.id }],
    },
    select: { id: true },
  });
  if (!cart) return null;
  const sequence = await tx.recoverySequence.findFirst({
    where: {
      cartId: cart.id,
      recoveryShareBps: { not: null },
      beneficiaryUserId: { not: null },
      isControl: false,
      state: { in: ['WAITING', 'ACTIVE', 'PAUSED', 'CONVERTED'] },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      recoveryShareBps: true,
      beneficiaryUserId: true,
    },
  });
  if (!sequence?.beneficiaryUserId || sequence.recoveryShareBps == null)
    return null;
  // Attribution: at least one message accepted by the provider before the payment.
  const paidAt = row.paidAt ?? row.updatedAt;
  const accepted = await tx.recoveryMessage.findFirst({
    where: {
      sequenceId: sequence.id,
      direction: 'OUTBOUND',
      state: 'SENT',
      OR: [{ sentAt: { lte: paidAt } }, { sentAt: null }],
    },
    select: { id: true },
  });
  if (!accepted) return null;
  if (sequence.beneficiaryUserId === row.userId) return null;
  return {
    userId: sequence.beneficiaryUserId,
    shareBps: sequence.recoveryShareBps,
  };
}

/**
 * Settles the admin's recovery share of a recovered sale inside the payment status transaction.
 * The seller's counter-entry is the mirror of the admin's (the seller net was credited in full
 * by the regular settlement). Status CAS is held by the caller.
 */
export async function settleRecovery(
  tx: Prisma.TransactionClient,
  row: Transaction,
  status: TransactionStatus,
  source: string,
): Promise<void> {
  if (row.settlementBasis !== 'FINAL_NET' || row.netAmount == null) return;
  const target =
    status === 'COMPLETED'
      ? 'AVAILABLE'
      : status === 'IN_MEDIATION'
        ? 'LOCKED'
        : ['REFUNDED', 'CHARGEBACK'].includes(status)
          ? 'REVERSED'
          : null;
  if (!target) return;

  let allocations = await tx.$queryRaw<RecoveryAllocationRow[]>`
    SELECT "userId", amount, state, "reversedAmount"
    FROM "RecoveryAllocation"
    WHERE "transactionId" = ${row.id}
    FOR UPDATE`;
  let sellerUserId = row.userId;

  if (!allocations.length) {
    const terms =
      status === 'COMPLETED' ? await recoveryAllocationTerms(tx, row) : null;
    if (!terms) {
      if (row.status !== 'PENDING' && row.status !== 'DRAFT') {
        // Nothing was allocated at the original settlement; keep no share.
        return;
      }
      return;
    }
    if (row.status !== 'PENDING' && row.status !== 'DRAFT')
      throw new ConflictException('Recuperação original ausente');
    if (target !== 'AVAILABLE')
      throw new ConflictException('Cobrança ainda não creditada');
    const sellerNet = coproductionOwnerNet(
      row.financialSnapshot,
      row.netAmount,
    );
    const amount = recoveryShareAmount(sellerNet, terms.shareBps);
    if (amount.lte(0)) return;
    await tx.$executeRaw`
      INSERT INTO "RecoveryAllocation"
        ("transactionId", "userId", amount, state, "reversedAmount", "shareBps")
      VALUES (${row.id}, ${terms.userId}, ${amount}, 'REVERSED', 0, ${terms.shareBps})`;
    allocations = [
      {
        userId: terms.userId,
        amount,
        state: 'REVERSED',
        reversedAmount: new Prisma.Decimal(0),
      },
    ];
  } else {
    sellerUserId = row.userId;
  }

  for (const share of allocations) {
    if (share.state === target) continue;
    const value = new Prisma.Decimal(share.amount).sub(share.reversedAmount);
    const adminBalance = (
      target === 'REVERSED' ? new Prisma.Decimal(0) : value
    ).sub(share.state === 'REVERSED' ? 0 : value);
    const adminLocked = (
      target === 'LOCKED' ? value : new Prisma.Decimal(0)
    ).sub(share.state === 'LOCKED' ? value : 0);
    const platformTag = row.platformTag;
    await applyWalletEntry(tx, {
      userId: share.userId,
      action: `RECOVERY_${status}`,
      source,
      platformTag,
      nature: 'RECOVERY',
      description: 'Recuperação de carrinho',
      balanceDelta: adminBalance,
      lockedDelta: adminLocked,
      transactionId: row.id,
      metadata: {
        ownerUserId: row.userId,
      },
    });
    await applyWalletEntry(tx, {
      userId: sellerUserId,
      action: `RECOVERY_${status}_SELLER`,
      source,
      platformTag,
      nature: 'RECOVERY',
      description: 'Recuperação de carrinho',
      balanceDelta: adminBalance.neg(),
      lockedDelta: adminLocked.neg(),
      transactionId: row.id,
      metadata: {
        beneficiaryUserId: share.userId,
      },
    });
    await tx.$executeRaw`
      UPDATE "RecoveryAllocation"
      SET state = ${target}::text,
          "reversedAmount" = CASE WHEN ${target}::text = 'REVERSED' THEN amount ELSE "reversedAmount" END
      WHERE "transactionId" = ${row.id}`;
  }
}
