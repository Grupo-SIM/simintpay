import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  applyWalletEntry,
  lockWalletLedger,
  assertWalletLedgerConsistency,
} from '../../wallet-ledger/wallet-ledger';

/** Transfer kinds: `kind` is the BalanceLog source; actions are `<kind>_OUT` and `<kind>_IN`. */
export type AtlasTransferKind =
  'ATLAS_AFFILIATE_MIGRATION' | 'ATLAS_WALLET_CREDIT';

export type AtlasTransferInput = {
  kind: AtlasTransferKind;
  fromUserId: string;
  toUserId: string;
  /** Reais, positive, at most two decimals. */
  amount: Prisma.Decimal.Value;
  /** Idempotency key, unique per kind. */
  referenceId: string;
  description: string;
};

export type AtlasTransferResult = {
  /** BalanceLog id of the credit entry; stable across replays. */
  id: string;
  /** Recipient balance after the transfer, in reais. */
  balance: Prisma.Decimal;
  /** False when the referenceId had already been applied. */
  applied: boolean;
};

/** Prisma reports 40001 as P2034 for model queries but as P2010 for raw ones (the ledger locks). */
function isSerializationFailure(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2034' ||
      (error.code === 'P2010' && error.message.includes('40001')))
  );
}

type Db = Pick<PrismaClient, '$transaction'>;

/**
 * Moves funds from the Atlas platform owner's wallet to another user's wallet: debit and credit
 * BalanceLog rows (platformTag ATLAS, nature TRANSFER) in one serializable transaction, so the
 * Wallet trigger moves both sides atomically. Idempotent by (kind, referenceId): a replay with the
 * same recipient and amount returns the original result without writing; a replay with different
 * data is a 409. The owner must have `balance - lockedBalance >= amount`.
 */
export async function transferFromAtlasOwner(
  db: Db,
  input: AtlasTransferInput,
): Promise<AtlasTransferResult> {
  const amount = new Prisma.Decimal(input.amount);
  if (
    !amount.isFinite() ||
    amount.lte(0) ||
    !amount.mul(100).isInteger() ||
    input.fromUserId === input.toUserId
  )
    throw new UnprocessableEntityException({
      code: 'INVALID_TRANSFER',
      message: 'Valor ou destino inválido',
    });
  const action = { out: `${input.kind}_OUT`, in: `${input.kind}_IN` };
  const metadata = {
    referenceId: input.referenceId,
    fromUserId: input.fromUserId,
    toUserId: input.toUserId,
    amount: amount.toFixed(2),
  };
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(
        async (tx) => {
          await tx.wallet.upsert({
            where: { userId: input.toUserId },
            create: { userId: input.toUserId },
            update: {},
          });
          // Same order for every writer: no deadlock between concurrent transfers.
          for (const id of [input.fromUserId, input.toUserId].sort())
            await lockWalletLedger(tx, id);
          // The owner's debit is the idempotency anchor: it exists for every applied transfer.
          const previous = await tx.balanceLog.findFirst({
            where: {
              userId: input.fromUserId,
              action: action.out,
              metadata: { path: ['referenceId'], equals: input.referenceId },
            },
          });
          const credit = (referenceId: string) =>
            tx.balanceLog.findFirstOrThrow({
              where: {
                userId: input.toUserId,
                action: action.in,
                metadata: { path: ['referenceId'], equals: referenceId },
              },
            });
          if (previous) {
            const saved = previous.metadata as Record<string, unknown> | null;
            if (
              saved?.toUserId !== input.toUserId ||
              !new Prisma.Decimal(String(saved?.amount ?? 0)).eq(amount)
            )
              throw new ConflictException(
                'referenceId já utilizado em outra operação',
              );
            const wallet = await tx.wallet.findUniqueOrThrow({
              where: { userId: input.toUserId },
            });
            return {
              id: (await credit(input.referenceId)).id,
              balance: wallet.balance,
              applied: false,
            };
          }
          await assertWalletLedgerConsistency(tx, input.fromUserId);
          const owner = await tx.wallet.findUnique({
            where: { userId: input.fromUserId },
          });
          const available = Prisma.Decimal.max(
            0,
            new Prisma.Decimal(owner?.balance ?? 0).sub(
              owner?.lockedBalance ?? 0,
            ),
          );
          if (available.lt(amount))
            throw new UnprocessableEntityException({
              code: 'OWNER_BALANCE_INSUFFICIENT',
              message: 'Saldo da carteira do Atlas insuficiente',
            });
          const common = {
            source: input.kind,
            platformTag: 'ATLAS',
            nature: 'TRANSFER' as const,
            description: input.description,
            metadata,
          };
          await applyWalletEntry(tx, {
            ...common,
            userId: input.fromUserId,
            action: action.out,
            balanceDelta: amount.neg(),
          });
          const wallet = await applyWalletEntry(tx, {
            ...common,
            userId: input.toUserId,
            action: action.in,
            balanceDelta: amount,
          });
          return {
            id: (await credit(input.referenceId)).id,
            balance: wallet.balance,
            applied: true,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      // Serialization failure or a concurrent writer of the same wallets: replay sees the winner.
      if (attempt < 5 && isSerializationFailure(error)) continue;
      throw error;
    }
  }
}
