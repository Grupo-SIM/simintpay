import { describe, expect, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import { balanceLogReads } from '../../../modules/offer/offer-charge.fixture';
import { ApproveWithdrawalUseCase } from './approve-withdrawal.use-case';

describe('withdrawal approval historical balance', () => {
  for (const remaining of [125, 0, -10]) {
    test(`freezes post-debit account balance ${remaining}, ignoring other reserves and the stale wallet`, async () => {
      const snapshots: unknown[] = [];
      // Ledger before approval: this withdrawal reserved 100 and another pending one reserved 20.
      const logs: any[] = [
        {
          userId: 'user',
          action: 'OPENING',
          balanceDelta: remaining + 100,
          lockedDelta: 0,
        },
        ...[
          { withdrawId: 'withdrawal', gross: 100 },
          { withdrawId: 'other', gross: 20 },
        ].map(({ withdrawId, gross }) => ({
          userId: 'user',
          action: 'WITHDRAW_REQUESTED',
          platformTag: 'RENOVADA',
          balanceDelta: 0,
          lockedDelta: gross,
          metadata: { withdrawId },
        })),
      ];
      const sum = (field: 'balanceDelta' | 'lockedDelta') =>
        logs.reduce(
          (total, log) => total.add(log[field]),
          new Prisma.Decimal(0),
        );
      // Same rule as the BalanceLog trigger: the wallet is the sum of its logs.
      const wallet = () => ({
        balance: sum('balanceDelta'),
        lockedBalance: sum('lockedDelta'),
      });
      const tx = {
        $executeRaw: async () => 1,
        withdrawRequest: {
          updateMany: async () => ({ count: 1 }),
          update: async (args: unknown) => {
            snapshots.push(args);
          },
        },
        wallet: {
          findUniqueOrThrow: async () => wallet(),
        },
        user: {
          findUnique: async () => ({
            externalPlatformUsers: [],
            platform: null,
          }),
        },
        balanceLog: {
          ...balanceLogReads(() => logs),
          create: async ({ data }: any) => {
            logs.push(data);
            return data;
          },
        },
      };
      const prisma = {
        withdrawRequest: {
          findUnique: async () => ({
            id: 'withdrawal',
            userId: 'user',
            status: 'PENDING',
            platform: 'renovada',
            grossAmount: new Prisma.Decimal(100),
            fee: new Prisma.Decimal(0),
            user: {
              wallet: {
                id: 'wallet',
                balance: new Prisma.Decimal(100),
                lockedBalance: new Prisma.Decimal(100),
              },
            },
          }),
        },
        $transaction: async (
          callback: (transaction: typeof tx) => Promise<void>,
        ) => callback(tx),
      };
      const realtime = { notifyWithdrawal: async () => {} };
      const useCase = new ApproveWithdrawalUseCase(
        prisma as never,
        realtime as never,
      );
      await useCase.execute('withdrawal');
      expect(snapshots).toEqual([
        {
          where: { id: 'withdrawal' },
          data: {
            remainingBalanceAfterWithdrawal: new Prisma.Decimal(remaining),
          },
        },
      ]);
      expect(wallet().balance.toNumber()).toBe(remaining);
      // Only this withdrawal's reserve is released.
      expect(wallet().lockedBalance.toNumber()).toBe(20);
    });
  }
});
