import { afterEach, expect, mock, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import { RevalidaSyncService } from '../../revalida/services/revalida-sync.service';
import { PlatformMaintenanceService } from '../../unified-platform/finance/platform-maintenance.service';
import { initializePlatformTaxasCache } from '../../platform-taxas/platform-taxas.store';

afterEach(async () => {
  await initializePlatformTaxasCache({
    platformTaxaOverride: { findMany: async () => [] },
  } as any);
});

function fixture(tag: string, before = 100, locked = 10) {
  const context = {
    id: 'product',
    tag,
    ownerUserId: 'owner',
    acquirer: 'DOM' as const,
  };
  const platform = {
    ...context,
    isActive: true,
    updatedAt: new Date(),
    owner: { isActive: true, isPurged: false },
  };
  const wallet = {
    id: 'wallet',
    version: 4,
    balance: new Prisma.Decimal(before),
    lockedBalance: new Prisma.Decimal(locked),
  };
  const tx: any = {
    platform: {
      findMany: mock(async () => [platform]),
      update: mock(async () => platform),
    },
    wallet: {
      findUnique: mock(async () => wallet),
      updateMany: mock(async () => ({ count: 1 })),
    },
    balanceLog: { create: mock(async () => ({})) },
    $executeRaw: mock(async () => 1),
  };
  const p: any = {
    platform: {
      findFirst: async () => platform,
      findMany: async () => [platform],
      findUnique: async () => null,
    },
    wallet: { findUnique: async () => wallet },
    $transaction: async (fn: any, options: any) => {
      expect(options.isolationLevel).toBe('Serializable');
      return fn(tx);
    },
  };
  return { context, tx, p, wallet };
}

test('REVALIDA liquid balance sync and canonical gross cents produce same wallet and ledger amounts', async () => {
  const synced = fixture('REVALIDA', 20, 10),
    canonical = fixture('REVALIDA', 20, 10);
  // LIQUIDEZ is no longer editable per platform: the default factor (0.9301) applies.
  const response = await new RevalidaSyncService(
    {} as any,
    synced.p,
    {} as any,
    {} as any,
  ).setWalletBalance(93.01);
  expect(response).toMatchObject({
    success: true,
    netBalance: 93.01,
    userId: 'owner',
  });
  expect(response.grossBalance).toBeCloseTo(100, 2);
  await new PlatformMaintenanceService(canonical.p).run(
    canonical.context,
    'set-balance',
    { balanceCents: 10000, reason: 'Saldo definido manualmente com liquidez' },
  );
  // The wallet moves through the BalanceLog trigger: only the log row is written.
  expect(synced.tx.wallet.updateMany).not.toHaveBeenCalled();
  const audit = synced.tx.balanceLog.create.mock.calls[0][0].data;
  const canonicalAudit = canonical.tx.balanceLog.create.mock.calls[0][0].data;
  for (const field of ['balanceDelta', 'lockedDelta'])
    expect(audit[field].eq(canonicalAudit[field])).toBe(true);
  expect(audit.action).toBe('WALLET_RECALCULATE');
  expect(audit.source).toBe('ADMIN_SYNC');
});

for (const tag of ['ATLAS', 'REVALIDA']) {
  test(`${tag} set-balance writes only the ledger difference`, async () => {
    const f = fixture(tag, 20, 10);
    const result = await new PlatformMaintenanceService(f.p).run(
      f.context,
      'set-balance',
      { balanceCents: 10000, reason: 'Ajuste autorizado' },
    );
    expect(result.after).toEqual({
      balanceCents: 10000,
      lockedBalanceCents: 1000,
    });
    expect(f.tx.wallet.updateMany).not.toHaveBeenCalled();
    const audit = f.tx.balanceLog.create.mock.calls[0][0].data;
    expect(audit.balanceDelta.eq(80)).toBe(true);
    expect(audit.lockedDelta.eq(0)).toBe(true);
  });

  test(`${tag} zero-wallet clears available and locked balances through the ledger`, async () => {
    const f = fixture(tag);
    const result = await new PlatformMaintenanceService(f.p).run(
      f.context,
      'zero-wallet',
      { reason: 'Reset autorizado' },
    );
    expect(result).toMatchObject({
      unit: 'cents',
      before: { balanceCents: 10000, lockedBalanceCents: 1000 },
      after: { balanceCents: 0, lockedBalanceCents: 0 },
    });
    expect(f.tx.wallet.updateMany).not.toHaveBeenCalled();
    const audit = f.tx.balanceLog.create.mock.calls[0][0].data;
    expect(audit.balanceDelta.eq(-100)).toBe(true);
    expect(audit.lockedDelta.eq(-10)).toBe(true);
  });

  test(`${tag} zero-wallet rejects a wallet shared with another platform`, async () => {
    const f = fixture(tag, 0, 0);
    f.tx.platform.findMany.mockImplementation(async () => [
      { tag },
      { tag: 'OTHER' },
    ]);
    await expect(
      new PlatformMaintenanceService(f.p).run(f.context, 'zero-wallet', {
        reason: 'Reset autorizado',
      }),
    ).rejects.toThrow();
    expect(f.tx.balanceLog.create).not.toHaveBeenCalled();
  });
}
