import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';
import { snapshotFrom } from '../coproduction/coproduction';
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

/**
 * Registers the difference between what the acquirer reports as refunded and what is recorded, and reverts
 * the matching share of the owner credit and of the legacy affiliate commission. The caller owns `p`: record,
 * wallet and audit commit or roll back together. Idempotent through the cumulative total (`externalRef`).
 *
 * Sales with a settlement snapshot (coproduction, affiliate, margin) are recorded but not debited here: their
 * allocations are per-beneficiary and are reverted by the full-refund flow, so a partial reversal needs
 * its own decision. That case is logged and flagged in the status history.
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

  const hasSnapshot = snapshotFrom(row.financialSnapshot) != null;
  let walletDebit = new Prisma.Decimal(0);
  if (!closing && !hasSnapshot) {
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
    if (credit && new Prisma.Decimal(credit.balanceDelta).gt(0)) {
      const alreadyDebited = await partialRefundWalletDebited(p, row.id);
      walletDebit = proportionalShare(credit.balanceDelta, total, gross).sub(
        alreadyDebited,
      );
      if (walletDebit.gt(0)) {
        await applyWalletEntry(p, {
          userId: row.userId,
          transactionId: row.id,
          action:
            row.settlementBasis === 'FINAL_NET'
              ? 'LINK_SETTLEMENT_PARTIAL_REFUND'
              : 'DOM_WEBHOOK_PARTIAL_REFUND',
          balanceDelta: walletDebit.neg(),
          lockedDelta: 0,
          source: input.source,
          metadata: {
            refundSequence: sequence,
            totalRefunded: total.toString(),
          },
        });
      }
    } else {
      logger.error(
        `Tx ${row.id}: crédito original não encontrado; estorno parcial registrado sem débito`,
      );
    }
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
  } else if (hasSnapshot) {
    logger.error(
      `Tx ${row.id} tem snapshot de liquidação (coprodução/afiliado): estorno parcial registrado sem reversão automática`,
    );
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
        ...(hasSnapshot ? { pendingAllocationReversal: true } : {}),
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
