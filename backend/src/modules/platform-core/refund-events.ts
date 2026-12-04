import type { Prisma } from '@prisma/client';

type Money = Prisma.Decimal.Value;

export type RefundRow = {
  sequence: number;
  amount: Money;
  netAmount: Money;
  totalRefunded: Money;
  occurredAt: Date;
};

/** Refund amounts of one outbound event, in reais. */
export type RefundAmounts = {
  sequence: number;
  refunded: number;
  refundedNet: number;
  totalRefunded: number;
  remaining: number;
  fullyRefunded: boolean;
};

const num = (v: Money) => Number(Number(v).toFixed(2));

/**
 * The refund that closes the sale is the last row when it reaches the sale amount. A sale refunded by a
 * status change without a row for the remainder keeps every row as a partial refund and the remainder
 * goes in the `purchase_refunded`.
 */
function closingRowOf(
  rows: RefundRow[],
  tx: { amount: Money },
): RefundRow | undefined {
  const last = rows.at(-1);
  return last && num(last.totalRefunded) >= num(tx.amount) ? last : undefined;
}

/** One `purchase_partially_refunded` per recorded refund that did not close the sale. */
export function partialRefundEvents(
  tx: { amount: Money },
  rows: RefundRow[],
): (RefundAmounts & { occurredAt: Date })[] {
  const closing = closingRowOf(rows, tx);
  return rows
    .filter((r) => r !== closing)
    .map((r) => ({
      sequence: r.sequence,
      occurredAt: r.occurredAt,
      refunded: num(r.amount),
      refundedNet: num(r.netAmount),
      totalRefunded: num(r.totalRefunded),
      remaining: num(Number(tx.amount) - Number(r.totalRefunded)),
      fullyRefunded: false,
    }));
}

/**
 * Amounts of the `purchase_refunded` that closes the sale: whatever remained after the earlier partial
 * refunds (the whole sale when there were none, as `refundSequence` 1).
 */
export function closingRefundAmounts(
  tx: { amount: Money; netAmount: Money | null },
  rows: RefundRow[],
): RefundAmounts {
  const closing = closingRowOf(rows, tx);
  const previous = rows.filter((r) => r !== closing);
  const previousTotal = Number(previous.at(-1)?.totalRefunded ?? 0);
  const previousNet = previous.reduce((s, r) => s + Number(r.netAmount), 0);
  return {
    sequence: closing?.sequence ?? previous.length + 1,
    refunded: num(Number(tx.amount) - previousTotal),
    refundedNet: num(Number(tx.netAmount ?? 0) - previousNet),
    totalRefunded: num(tx.amount),
    remaining: 0,
    fullyRefunded: true,
  };
}

const toCents = (reais: number) => Math.round(reais * 100);

/** Refund fields of the signed (cents) body. */
export function refundCentsFields(a: RefundAmounts) {
  return {
    refundedAmountCents: toCents(a.refunded),
    refundedNetAmountCents: toCents(a.refundedNet),
    totalRefundedAmountCents: toCents(a.totalRefunded),
    remainingAmountCents: toCents(a.remaining),
    refundSequence: a.sequence,
    fullyRefunded: a.fullyRefunded,
  };
}

/** Refund fields of the unsigned (reais) body. */
export function refundReaisFields(a: RefundAmounts) {
  return {
    refundedAmount: a.refunded,
    refundedNetAmount: a.refundedNet,
    totalRefundedAmount: a.totalRefunded,
    remainingAmount: a.remaining,
    refundSequence: a.sequence,
    fullyRefunded: a.fullyRefunded,
  };
}
