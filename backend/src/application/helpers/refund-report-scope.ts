import { type Prisma, TransactionStatus } from '@prisma/client';

/**
 * Transactions that count as "estornos" in reports: fully refunded sales plus
 * COMPLETED sales that were partially refunded. A fully refunded row keeps its
 * own netAmount as the refund value (it also carries refundedNetAmount), so the
 * two groups never overlap.
 */
export const refundedTransactionsWhere: Prisma.TransactionWhereInput = {
  OR: [
    { status: TransactionStatus.REFUNDED },
    {
      status: TransactionStatus.COMPLETED,
      refundedNetAmount: { gt: 0 },
    },
  ],
};

/** Refunded net value of one transaction without double counting. */
export function refundedNetValue(tx: {
  status: string;
  netAmount: unknown;
  refundedNetAmount?: unknown;
}): number {
  if (tx.status === 'REFUNDED' || tx.status === 'CHARGEBACK') {
    return Number(tx.netAmount ?? 0);
  }
  return Number(tx.refundedNetAmount ?? 0);
}
