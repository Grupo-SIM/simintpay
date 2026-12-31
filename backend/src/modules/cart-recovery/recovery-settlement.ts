import { ConflictException } from '@nestjs/common';
import {
  Prisma,
  type Transaction,
  type TransactionStatus,
} from '@prisma/client';
import {
  allocateNet,
  coproductionOwnerNet,
  lineShares,
  snapshotFrom,
} from '../coproduction/coproduction';
import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';

type RecoveryAllocationRow = {
  userId: string;
  payerUserId: string;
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

export type RecoveryPayerShare = {
  payerUserId: string;
  amount: Prisma.Decimal;
};

/**
 * Seller net per payer: a multi-offer cart splits the net per line and each line's seller pays on
 * its own share; other sales have a single payer (the transaction owner), after affiliate and
 * coproducers. The beneficiary never pays itself.
 */
export function recoveryPayerShares(
  financialSnapshot: unknown,
  netAmount: Prisma.Decimal,
  shareBps: number,
  beneficiaryUserId: string,
  fallbackPayerUserId: string,
): RecoveryPayerShare[] {
  const snapshot = snapshotFrom(financialSnapshot as Prisma.JsonValue);
  const byPayer = new Map<string, Prisma.Decimal>();
  const add = (payer: string, amount: Prisma.Decimal) => {
    if (payer === beneficiaryUserId || amount.lte(0)) return;
    byPayer.set(
      payer,
      (byPayer.get(payer) ?? new Prisma.Decimal(0)).add(amount),
    );
  };
  if (snapshot?.lines?.length) {
    for (const { line, amount } of lineShares(snapshot, netAmount)) {
      const ownerNet =
        allocateNet(line, amount).find((row) => row.userId === line.ownerUserId)
          ?.amount ?? new Prisma.Decimal(0);
      add(line.ownerUserId, recoveryShareAmount(ownerNet, shareBps));
    }
  } else {
    const sellerNet = coproductionOwnerNet(financialSnapshot, netAmount);
    add(fallbackPayerUserId, recoveryShareAmount(sellerNet, shareBps));
  }
  return [...byPayer.entries()]
    .map(([payerUserId, amount]) => ({ payerUserId, amount }))
    .sort((a, b) => a.payerUserId.localeCompare(b.payerUserId));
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
  return {
    userId: sequence.beneficiaryUserId,
    shareBps: sequence.recoveryShareBps,
  };
}

/**
 * Settles the admin's recovery share of a recovered sale inside the payment status transaction.
 * Each payer's counter-entry mirrors the admin's (the seller net was credited in full by the
 * regular settlement). Status CAS is held by the caller.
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
    SELECT "userId", "payerUserId", amount, state, "reversedAmount"
    FROM "RecoveryAllocation"
    WHERE "transactionId" = ${row.id}
    ORDER BY "payerUserId"
    FOR UPDATE`;

  if (!allocations.length) {
    const terms =
      status === 'COMPLETED' ? await recoveryAllocationTerms(tx, row) : null;
    if (!terms) return;
    if (row.status !== 'PENDING' && row.status !== 'DRAFT')
      throw new ConflictException('Recuperação original ausente');
    if (target !== 'AVAILABLE')
      throw new ConflictException('Cobrança ainda não creditada');
    const shares = recoveryPayerShares(
      row.financialSnapshot,
      row.netAmount,
      terms.shareBps,
      terms.userId,
      row.userId,
    );
    if (!shares.length) return;
    for (const share of shares)
      await tx.$executeRaw`
        INSERT INTO "RecoveryAllocation"
          ("transactionId", "payerUserId", "userId", amount, state, "reversedAmount", "shareBps")
        VALUES (${row.id}, ${share.payerUserId}, ${terms.userId}, ${share.amount}, 'REVERSED', 0, ${terms.shareBps})`;
    allocations = shares.map((share) => ({
      userId: terms.userId,
      payerUserId: share.payerUserId,
      amount: share.amount,
      state: 'REVERSED',
      reversedAmount: new Prisma.Decimal(0),
    }));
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
        payerUserId: share.payerUserId,
      },
    });
    await applyWalletEntry(tx, {
      userId: share.payerUserId,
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
      WHERE "transactionId" = ${row.id} AND "payerUserId" = ${share.payerUserId}`;
  }
}
