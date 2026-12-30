import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import { PlatformMaintenanceService } from '../../unified-platform/finance/platform-maintenance.service';
import { initializePlatformTaxasCache } from '../../platform-taxas/platform-taxas.store';

beforeEach(async () =>
  initializePlatformTaxasCache({
    platformTaxaOverride: {
      findMany: async () => [{ tag: 'BOSQUE', key: 'TAXA_SERVICO', value: 0 }],
    },
  } as any),
);
afterEach(async () =>
  initializePlatformTaxasCache({
    platformTaxaOverride: { findMany: async () => [] },
  } as any),
);
function fixture() {
  const context = {
    id: 'p',
    tag: 'BOSQUE',
    ownerUserId: 'owner',
    acquirer: 'DOM' as const,
  };
  const state = {
    earned: 100,
    withdrawn: 0,
    wallet: 100,
    locked: 10,
    inTransaction: false,
    concurrentEarned: undefined as number | undefined,
    concurrentWallet: undefined as number | undefined,
  };
  const platform = {
    ...context,
    updatedAt: new Date(0),
    isActive: true,
    owner: { isActive: true, isPurged: false },
  };
  const p: any = {
    platform: {
      findMany: async () => [platform],
      update: async () => platform,
    },
    user: { findMany: async () => [{ id: 'owner' }] },
    wallet: {
      findUnique: async () => ({
        id: 'wallet',
        version: 4,
        balance: new Prisma.Decimal(state.wallet),
        lockedBalance: new Prisma.Decimal(state.locked),
      }),
      updateMany: mock(async () => ({ count: 1 })),
    },
    transaction: {
      aggregate: async () => ({ _sum: { netAmount: state.earned } }),
      count: async () => 0,
    },
    withdrawRequest: {
      findMany: async () => [{ grossAmount: state.withdrawn }],
      create: mock(async ({ data }: any) => {
        state.withdrawn += data.grossAmount;
        return { id: 'baseline', ...data };
      }),
    },
    balanceLog: { create: mock(async () => ({})) },
    $executeRaw: mock(async () => 1),
    $transaction: async (fn: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      if (state.concurrentEarned !== undefined)
        state.earned = state.concurrentEarned;
      if (state.concurrentWallet !== undefined)
        state.wallet = state.concurrentWallet;
      return fn(p);
    },
  };
  return {
    state,
    p,
    context,
    core: new PlatformMaintenanceService(p),
  };
}
const baseline = (f: ReturnType<typeof fixture>, amountCents: number) =>
  f.core.run(f.context, 'baseline', {
    amountCents,
    reason: 'Liquidação externa',
  });
test('Bosque baseline appends an accounting deduction without moving the cash wallet', async () => {
  const f = fixture();
  expect(await baseline(f, 3000)).toMatchObject({
    beforeAvailableCents: 10000,
    appliedCents: 3000,
    afterAvailableCents: 7000,
  });
  expect(f.p.withdrawRequest.create).toHaveBeenCalledTimes(1);
  expect(f.state.withdrawn).toBe(30);
  expect(f.p.wallet.updateMany).not.toHaveBeenCalled();
});
test('Bosque baseline recalculates inside transaction and repeated request cannot over-deduct', async () => {
  const f = fixture();
  f.state.concurrentEarned = 40;
  expect(await baseline(f, 10000)).toMatchObject({
    beforeAvailableCents: 4000,
    appliedCents: 4000,
    afterAvailableCents: 0,
  });
  expect(await baseline(f, 10000)).toMatchObject({
    beforeAvailableCents: 0,
    afterAvailableCents: 0,
  });
  expect(f.p.withdrawRequest.create).toHaveBeenCalledTimes(1);
  expect(f.state.withdrawn).toBe(40);
});
test('Bosque baseline consumed before transaction creates no withdrawal or audit', async () => {
  const f = fixture();
  f.state.concurrentEarned = 0;
  expect(await baseline(f, 10000)).toMatchObject({
    beforeAvailableCents: 0,
    afterAvailableCents: 0,
  });
  expect(f.p.withdrawRequest.create).not.toHaveBeenCalled();
  expect(f.p.balanceLog.create).not.toHaveBeenCalled();
});
test('Bosque set-balance returns the corrected snapshot and logs the difference', async () => {
  const f = fixture();
  const result = await f.core.run(f.context, 'set-balance', {
    balanceCents: 5000,
    lockedBalanceCents: 200,
    reason: 'Correção',
  });
  expect(result.after).toEqual({ balanceCents: 5000, lockedBalanceCents: 200 });
  const audit = (f.p.balanceLog.create.mock.calls as any)[0][0].data;
  expect(Number(audit.balanceDelta)).toBe(-50);
  expect(Number(audit.lockedDelta)).toBe(-8);
});
test('Bosque delta uses transactional wallet rather than stale pre-read and preserves locked balance', async () => {
  const f = fixture();
  f.state.concurrentWallet = 200;
  const result = await f.core.run(f.context, 'adjust-balance', {
    deltaCents: 525,
    reason: 'Ajuste',
  });
  expect(result.after).toEqual({
    balanceCents: 20525,
    lockedBalanceCents: 1000,
  });
});
test('negative resulting wallet is rejected without writes', async () => {
  const f = fixture();
  await expect(
    f.core.run(f.context, 'adjust-balance', {
      deltaCents: -20000,
      reason: 'Ajuste',
    }),
  ).rejects.toThrow('Saldo não pode ser negativo');
  expect(f.p.balanceLog.create).not.toHaveBeenCalled();
});
