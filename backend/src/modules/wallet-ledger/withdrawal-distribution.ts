import { Prisma } from '@prisma/client';
import {
  WALLET_UNIDENTIFIED_KEY,
  walletUserBuckets,
} from '../../application/services/wallet-balance-report';
import { applyWalletEntry } from './wallet-ledger';

type Client = Prisma.TransactionClient;

export type WithdrawalShare = {
  /** Canonical platform tag; null only with `unidentified` (the "Transferências" bucket) or a legacy undistributed log. */
  platformTag: string | null;
  unidentified: boolean;
  amount: Prisma.Decimal;
};

/**
 * Splits `grossCents` over the positive `available` shares, proportionally, in whole cents. The rounding
 * remainder goes to the largest share so the parts always sum to the total.
 */
export function allocateCents(
  grossCents: number,
  shares: { id: string; availableCents: number }[],
): { id: string; cents: number }[] {
  const positive = shares.filter((share) => share.availableCents > 0);
  const base = positive.reduce((sum, share) => sum + share.availableCents, 0);
  if (!positive.length || grossCents <= 0) return [];
  const parts = positive.map((share) => ({
    id: share.id,
    available: share.availableCents,
    cents: Math.floor((grossCents * share.availableCents) / base),
  }));
  const rest = grossCents - parts.reduce((sum, part) => sum + part.cents, 0);
  const largest = parts.reduce((a, b) => (b.available > a.available ? b : a));
  largest.cents += rest;
  return parts
    .filter((part) => part.cents > 0)
    .map(({ id, cents }) => ({ id, cents }));
}

const toShare = (part: { id: string; cents: number }): WithdrawalShare => ({
  platformTag: part.id === WALLET_UNIDENTIFIED_KEY ? null : part.id,
  unidentified: part.id === WALLET_UNIDENTIFIED_KEY,
  amount: new Prisma.Decimal(part.cents).div(100),
});

/** How a withdrawal without an explicit platform is spread over the platforms the person holds balance in. */
export async function distributeWithdrawal(
  client: Client,
  userId: string,
  gross: Prisma.Decimal.Value,
): Promise<WithdrawalShare[]> {
  const grossAmount = new Prisma.Decimal(gross);
  const buckets = await walletUserBuckets(client, userId);
  const parts = allocateCents(
    grossAmount.mul(100).toDecimalPlaces(0).toNumber(),
    buckets.map((bucket) => ({
      id: bucket.key,
      availableCents: bucket.availableCents,
    })),
  );
  if (!parts.length)
    return [{ platformTag: null, unidentified: false, amount: grossAmount }];
  return parts.map(toShare);
}

/**
 * Splits an administrative debit without a platform like a general withdrawal, but only up to the balance the
 * platforms have: a debit may leave the account negative, and that excess belongs to no platform ("Transferências").
 */
export function allocateDebitCents(
  debitCents: number,
  shares: { id: string; availableCents: number }[],
): { id: string; cents: number }[] {
  const available = shares.reduce(
    (sum, share) => sum + Math.max(share.availableCents, 0),
    0,
  );
  const parts = allocateCents(Math.min(debitCents, available), shares);
  const excess = debitCents - available;
  if (excess <= 0) return parts;
  const others = parts.find((part) => part.id === WALLET_UNIDENTIFIED_KEY);
  if (others) others.cents += excess;
  else parts.push({ id: WALLET_UNIDENTIFIED_KEY, cents: excess });
  return parts;
}

/** Platform shares of an administrative debit without a platform. The caller holds the wallet ledger lock. */
export async function distributeDebit(
  client: Client,
  userId: string,
  amount: Prisma.Decimal.Value,
): Promise<WithdrawalShare[]> {
  const buckets = await walletUserBuckets(client, userId);
  return allocateDebitCents(
    new Prisma.Decimal(amount).mul(100).toDecimalPlaces(0).toNumber(),
    buckets.map((bucket) => ({
      id: bucket.key,
      availableCents: bucket.availableCents,
    })),
  ).map(toShare);
}

/**
 * Reserves (locks) a withdrawal in the ledger. With an explicit platform the whole amount is one log of that
 * platform; otherwise it is distributed over the platforms, so the sum of the platform buckets keeps matching the
 * person's wallet. The caller holds the wallet ledger lock and runs inside its transaction.
 */
export async function reserveWithdrawal(
  client: Client,
  input: {
    userId: string;
    withdrawId: string;
    gross: Prisma.Decimal.Value;
    platform: string | null;
    description?: string;
    metadata?: Record<string, Prisma.InputJsonValue>;
  },
) {
  const shares: WithdrawalShare[] = input.platform
    ? [
        {
          platformTag: input.platform,
          unidentified: false,
          amount: new Prisma.Decimal(input.gross),
        },
      ]
    : await distributeWithdrawal(client, input.userId, input.gross);
  for (const share of shares) {
    await applyWalletEntry(client, {
      userId: input.userId,
      action: 'WITHDRAW_REQUESTED',
      balanceDelta: 0,
      lockedDelta: share.amount,
      source: 'WITHDRAW',
      platformTag: share.platformTag,
      description: input.description,
      metadata: {
        ...input.metadata,
        withdrawId: input.withdrawId,
        ...(share.unidentified ? { allocation: 'unidentified' } : {}),
      },
    });
  }
}

/**
 * Settles a reserved withdrawal replaying each reservation log (same platform, same amount): approving debits
 * the wallet and releases the lock, rejecting only releases the lock. Withdrawals without reservation logs
 * (legacy) fall back to one entry for the whole amount on `withdraw.platform`.
 */
export async function settleWithdrawal(
  client: Client,
  input: {
    withdraw: {
      id: string;
      userId: string;
      platform: string | null;
      grossAmount: Prisma.Decimal.Value;
    };
    outcome: 'APPROVED' | 'REJECTED';
    source: string;
    description?: string;
  },
) {
  const { withdraw } = input;
  const reservations = await client.balanceLog.findMany({
    where: {
      userId: withdraw.userId,
      action: 'WITHDRAW_REQUESTED',
      metadata: { path: ['withdrawId'], equals: withdraw.id },
    },
    orderBy: { createdAt: 'asc' },
  });
  const parts = reservations.length
    ? reservations.map((log) => ({
        amount: new Prisma.Decimal(log.lockedDelta),
        platformTag: log.platformTag,
        metadata: {
          withdrawId: withdraw.id,
          ...((log.metadata as { allocation?: string } | null)?.allocation
            ? { allocation: 'unidentified' }
            : {}),
        } as Prisma.InputJsonValue,
      }))
    : [
        {
          amount: new Prisma.Decimal(withdraw.grossAmount),
          platformTag: withdraw.platform,
          metadata: { withdrawId: withdraw.id } as Prisma.InputJsonValue,
        },
      ];
  let wallet;
  for (const part of parts) {
    wallet = await applyWalletEntry(client, {
      userId: withdraw.userId,
      action: `WITHDRAW_${input.outcome}`,
      balanceDelta: input.outcome === 'APPROVED' ? part.amount.neg() : 0,
      lockedDelta: part.amount.neg(),
      source: input.source,
      platformTag: part.platformTag,
      description: input.description,
      metadata: part.metadata,
    });
  }
  return wallet!;
}
