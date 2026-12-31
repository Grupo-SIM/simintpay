import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';
import { hasAllocations, snapshotFrom } from '../coproduction/coproduction';
import { canonicalTransactionPlatformTag } from './transaction-platform';
import { AffiliateCommissionService } from '../../application/services/affiliate-commission.service';
import { Logger } from '@nestjs/common';
import { Prisma, type Transaction } from '@prisma/client';

const logger = new Logger('PartialRefund');

export const PARTIAL_REFUND_ACTIONS = [
  'LINK_SETTLEMENT_PARTIAL_REFUND',
  'DOM_WEBHOOK_PARTIAL_REFUND',
];

const cents = (value: Prisma.Decimal.Value) =>
  new Prisma.Decimal(value).mul(100).toDecimalPlaces(0).toNumber();

/** Proportional share of `base` for `refunded` out of `gross`, rounded to cents (cumulative, so residue never accumulates). */
export function proportionalShare(
  base: Prisma.Decimal.Value,
  refunded: Prisma.Decimal.Value,
  gross: Prisma.Decimal.Value,
): Prisma.Decimal {
  const total = new Prisma.Decimal(gross);
  if (total.lte(0)) return new Prisma.Decimal(0);
  return new Prisma.Decimal(base)
    .mul(refunded)
    .div(total)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export type PartialRefundInput = {
  /** Cumulative gross refunded as reported by the acquirer (reais). The acquirer's total is the source of truth. */
  totalRefunded: Prisma.Decimal.Value;
  source: 'DOM_WEBHOOK' | 'DOM_POLL' | 'DOM_SYNC';
  occurredAt?: Date;
  /** The refund reaches the full amount: record it but leave the wallet to the REFUNDED status flow. */
  closing?: boolean;
};

export type PartialRefundResult = {
  applied: boolean;
  reason?: 'not-new' | 'exceeds-balance' | 'lost-race';
  sequence?: number;
  amount?: Prisma.Decimal;
  netAmount?: Prisma.Decimal;
  totalRefunded?: Prisma.Decimal;
  fullyRefunded?: boolean;
};

/** Sum of owner wallet debits already made by partial refunds (positive). */
export async function partialRefundWalletDebited(
  p: Prisma.TransactionClient,
  transactionId: string,
): Promise<Prisma.Decimal> {
  const logs = await p.balanceLog.findMany({
    where: { transactionId, action: { in: PARTIAL_REFUND_ACTIONS } },
    select: { balanceDelta: true },
  });
  return logs.reduce(
    (sum, log) => sum.add(new Prisma.Decimal(log.balanceDelta).abs()),
    new Prisma.Decimal(0),
  );
}

type ReversalContext = {
  total: Prisma.Decimal;
  gross: Prisma.Decimal;
  sequence: number;
  source: PartialRefundInput['source'];
};

async function reverseOwnerCredit(
  p: Prisma.TransactionClient,
  row: Transaction,
  ctx: ReversalContext,
): Promise<Prisma.Decimal> {
  const credit = await p.balanceLog.findFirst({
    where: {
      transactionId: row.id,
      action: {
        in: [
          'DOM_WEBHOOK_COMPLETED',
          'CHARGE_APPROVED_COMPLETED',
          'LINK_SETTLEMENT_COMPLETED',
        ],
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  if (!credit || !new Prisma.Decimal(credit.balanceDelta).gt(0)) {
    logger.error(
      `Tx ${row.id}: crédito original não encontrado; estorno parcial registrado sem débito`,
    );
    return new Prisma.Decimal(0);
  }
  const alreadyDebited = await partialRefundWalletDebited(p, row.id);
  const debit = proportionalShare(
    credit.balanceDelta,
    ctx.total,
    ctx.gross,
  ).sub(alreadyDebited);
  if (debit.gt(0)) {
    await applyWalletEntry(p, {
      userId: row.userId,
      transactionId: row.id,
      action:
        row.settlementBasis === 'FINAL_NET'
          ? 'LINK_SETTLEMENT_PARTIAL_REFUND'
          : 'DOM_WEBHOOK_PARTIAL_REFUND',
      balanceDelta: debit.neg(),
      lockedDelta: 0,
      source: ctx.source,
      metadata: {
        refundSequence: ctx.sequence,
        totalRefunded: ctx.total.toString(),
      },
    });
  }
  return debit.gt(0) ? debit : new Prisma.Decimal(0);
}

type AllocationTable = {
  table:
    | 'CoproductionAllocation'
    | 'AffiliateAllocation'
    | 'MarginAffiliateAllocation'
    | 'RecoveryAllocation';
  action: string;
  nature: 'COPRODUCTION' | 'AFFILIATE' | 'RECOVERY';
  /** The recovered share also credits the seller back, mirroring the debit. */
  counterpartySeller?: boolean;
};

const ALLOCATION_TABLES: AllocationTable[] = [
  {
    table: 'CoproductionAllocation',
    action: 'COPRODUCTION_PARTIAL_REFUND',
    nature: 'COPRODUCTION',
  },
  {
    table: 'AffiliateAllocation',
    action: 'AFFILIATE_PARTIAL_REFUND',
    nature: 'AFFILIATE',
  },
  {
    table: 'MarginAffiliateAllocation',
    action: 'AFFILIATE_MARGIN_PARTIAL_REFUND',
    nature: 'AFFILIATE',
  },
  {
    table: 'RecoveryAllocation',
    action: 'RECOVERY_PARTIAL_REFUND',
    nature: 'RECOVERY',
    counterpartySeller: true,
  },
];

type AllocationRow = {
  userId: string;
  payerUserId?: string | null;
  amount: Prisma.Decimal;
  state: 'AVAILABLE' | 'LOCKED' | 'REVERSED';
  reversedAmount: Prisma.Decimal;
};

/**
 * Reverts each stored allocation by round(amount x refunded / gross) minus what earlier partial refunds
 * already took, so rounding never accumulates. Rows are locked FOR UPDATE ordered by userId (same as the
 * settlers); the state is untouched until the status flow reverts the remainder. LOCKED shares also
 * release the matching reserve. Returns the total debited across all beneficiaries.
 */
async function reverseAllocationsProportionally(
  p: Prisma.TransactionClient,
  row: Transaction,
  ctx: ReversalContext,
): Promise<Prisma.Decimal> {
  let debited = new Prisma.Decimal(0);
  for (const {
    table,
    action,
    nature,
    counterpartySeller,
  } of ALLOCATION_TABLES) {
    const allocations = await p.$queryRaw<AllocationRow[]>(
      Prisma.sql`SELECT "userId", ${counterpartySeller ? Prisma.sql`"payerUserId",` : Prisma.empty} amount, state, "reversedAmount" FROM ${Prisma.raw(`"${table}"`)} WHERE "transactionId" = ${row.id} ORDER BY "userId" FOR UPDATE`,
    );
    for (const share of allocations) {
      if (share.state === 'REVERSED') continue;
      const amount = new Prisma.Decimal(share.amount);
      const target = proportionalShare(amount, ctx.total, ctx.gross);
      const debit = target.sub(share.reversedAmount);
      if (debit.lte(0)) continue;
      await applyWalletEntry(p, {
        userId: share.userId,
        transactionId: row.id,
        action,
        source: ctx.source,
        platformTag:
          canonicalTransactionPlatformTag(row.platformTag) === 'EBOOK'
            ? 'EBOOK'
            : row.platformTag,
        nature,
        balanceDelta: debit.neg(),
        lockedDelta: share.state === 'LOCKED' ? debit.neg() : 0,
        metadata: {
          refundSequence: ctx.sequence,
          totalRefunded: ctx.total.toString(),
        },
      });
      if (counterpartySeller) {
        await applyWalletEntry(p, {
          userId: share.payerUserId ?? row.userId,
          transactionId: row.id,
          action: `${action}_SELLER`,
          source: ctx.source,
          platformTag:
            canonicalTransactionPlatformTag(row.platformTag) === 'EBOOK'
              ? 'EBOOK'
              : row.platformTag,
          nature,
          balanceDelta: debit,
          lockedDelta: share.state === 'LOCKED' ? debit : 0,
          metadata: {
            refundSequence: ctx.sequence,
            totalRefunded: ctx.total.toString(),
            beneficiaryUserId: share.userId,
          },
        });
      }
      await p.$executeRaw(
        Prisma.sql`UPDATE ${Prisma.raw(`"${table}"`)} SET "reversedAmount" = ${target} WHERE "transactionId" = ${row.id} AND "userId" = ${share.userId}${counterpartySeller ? Prisma.sql` AND "payerUserId" = ${share.payerUserId ?? row.userId}` : Prisma.empty}`,
      );
      debited = debited.add(debit);
    }
  }
  return debited;
}

/**
 * Registers the difference between what the acquirer reports as refunded and what is recorded, and reverts
 * the matching share of the owner credit and of the legacy affiliate commission. The caller owns `p`: record,
 * wallet and audit commit or roll back together. Idempotent through the cumulative total (`externalRef`).
 *
 * Sales with a settlement snapshot (coproduction, affiliate, margin) revert every beneficiary's allocation
 * proportionally and record it in `reversedAmount`; the full-refund flow reverts only the remainder.
 */
export async function applyPartialRefund(
  p: Prisma.TransactionClient,
  row: Transaction,
  input: PartialRefundInput,
): Promise<PartialRefundResult> {
  const gross = new Prisma.Decimal(row.amount);
  const total = new Prisma.Decimal(input.totalRefunded).toDecimalPlaces(2);
  const previous = new Prisma.Decimal(row.refundedAmount);
  if (total.lte(previous)) return { applied: false, reason: 'not-new' };
  if (total.gt(gross)) {
    logger.error(
      `Estorno de ${total} excede o valor ${gross} da tx ${row.id}; nada foi debitado`,
    );
    return { applied: false, reason: 'exceeds-balance' };
  }

  const amount = total.sub(previous);
  const totalNet =
    row.netAmount == null
      ? new Prisma.Decimal(0)
      : proportionalShare(row.netAmount, total, gross);
  const netAmount = totalNet.sub(row.refundedNetAmount);
  const closing = input.closing || total.eq(gross);

  // Optimistic claim: a concurrent notification for the same sale loses here and debits nothing.
  const claimed = await p.transaction.updateMany({
    where: { id: row.id, refundedAmount: previous },
    data: { refundedAmount: total, refundedNetAmount: totalNet },
  });
  if (claimed.count !== 1) return { applied: false, reason: 'lost-race' };

  const sequence =
    (await p.transactionRefund.count({
      where: { transactionId: row.id },
    })) + 1;
  await p.transactionRefund.create({
    data: {
      transactionId: row.id,
      sequence,
      amount,
      netAmount,
      totalRefunded: total,
      source: input.source,
      externalRef: `total:${cents(total)}`,
      occurredAt: input.occurredAt ?? new Date(),
    },
  });

  const snapshot = snapshotFrom(row.financialSnapshot);
  const hasSnapshot = snapshot != null;
  let walletDebit = new Prisma.Decimal(0);
  if (!closing) {
    // Beneficiaries with a stored allocation (coproduction incl. the owner, affiliate, margin) are reverted
    // per allocation; the owner of a sale without coproduction participants follows the regular credit.
    const allocationDebit = hasSnapshot
      ? await reverseAllocationsProportionally(p, row, {
          total,
          gross,
          sequence,
          source: input.source,
        })
      : new Prisma.Decimal(0);
    const ownerHasAllocation = hasAllocations(snapshot);
    if (!ownerHasAllocation) {
      walletDebit = await reverseOwnerCredit(p, row, {
        total,
        gross,
        sequence,
        source: input.source,
      });
    }
    walletDebit = walletDebit.add(allocationDebit);
    const commission = await p.affiliateCommission.findUnique({
      where: { transactionId: row.id },
    });
    if (commission?.status === 'CREDITED') {
      await new AffiliateCommissionService().reversePartialForTransaction(
        p,
        row.id,
        proportionalShare(commission.commissionAmount, total, gross),
      );
    }
  }

  await p.transactionStatusHistory.create({
    data: {
      transactionId: row.id,
      fromStatus: row.status,
      toStatus: row.status,
      metadata: {
        reason: 'partial-refund',
        source: input.source,
        refundSequence: sequence,
        refundedAmount: amount.toString(),
        totalRefunded: total.toString(),
        fullyRefunded: total.eq(gross),
        walletDebit: walletDebit.toString(),
      },
    },
  });

  return {
    applied: true,
    sequence,
    amount,
    netAmount,
    totalRefunded: total,
    fullyRefunded: total.eq(gross),
  };
}
