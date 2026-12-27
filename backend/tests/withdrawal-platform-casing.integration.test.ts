import { afterAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { IntegrationFinanceService } from '../src/modules/integrations/integration-finance.service';
import { PlatformCustomerReports } from '../src/modules/platform-core/platform-customer-reports';
import { InternalAreaflixFinanceService } from '../src/modules/unified-platform/finance/legacy-areaflix-finance.service';
import { PlatformFinanceService } from '../src/modules/unified-platform/finance/platform-finance.service';
import { applyWalletEntry } from '../src/modules/wallet-ledger/wallet-ledger';

const url = process.env.OFFER_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = db ? test : test.skip;
afterAll(() => db?.$disconnect());

async function owner(tag: string) {
  const cpf = String(Date.now()).slice(-11).padStart(11, '1');
  const user = await db!.user.create({
    data: {
      email: `${crypto.randomUUID()}@local.test`,
      name: 'Dono',
      password: 'test',
      cpf,
      clientStatus: 'APPROVED',
    },
  });
  await db!.wallet.create({ data: { userId: user.id, balance: 0 } });
  const platform = await db!.platform.upsert({
    where: { tag },
    update: { ownerUserId: user.id, isActive: true },
    create: { tag, name: tag, ownerUserId: user.id },
  });
  await db!.$transaction((tx) =>
    applyWalletEntry(tx, {
      userId: user.id,
      action: 'TEST_CREDIT',
      balanceDelta: 1000,
      lockedDelta: 0,
      source: 'TEST',
      platformTag: tag,
    }),
  );
  return { user, platform, cpf };
}

run(
  'a withdrawal is stored with the canonical tag and every reader finds it',
  async () => {
    const { user, platform, cpf } = await owner('AREAFLIX');
    const finance = new PlatformFinanceService(db as never);
    const areaflix = new InternalAreaflixFinanceService(db as never, finance);
    // the alias services of the other platforms still pass the lower-case tag
    const created = await finance.createWithdrawal({
      userId: user.id,
      platform: 'areaflix',
      amount: 145,
      grossAmount: 150,
      fee: 5,
      pixKey: 'pix',
      reserveWallet: true,
    });
    expect(created.platform).toBe('AREAFLIX');
    expect((await areaflix.withdrawals(cpf)).withdrawals).toHaveLength(1);
    expect(await areaflix.withdrawalTotals(cpf)).toEqual({
      pendingGross: 150,
      completedGross: 0,
    });
    await expect(
      areaflix.requestWithdraw({ cpf, amount: 200, pixKey: 'pix' }),
    ).rejects.toThrow('em andamento');
    const report = (await new PlatformCustomerReports(
      db as never,
      platform as never,
    ).getDashboardData('hoje', { sub: user.id })) as {
      selected: { withdrawals: number };
    };
    expect(report.selected.withdrawals).toBe(1);

    // rows an alias wrote in lower case before the fix are normalized by the migration
    await db!.withdrawRequest.update({
      where: { id: created.id },
      data: { platform: 'areaflix' },
    });
    await db!.$executeRawUnsafe(
      readFileSync(
        join(
          import.meta.dir,
          '../prisma/migrations/20261227120000_withdraw_platform_canonical_again/migration.sql',
        ),
        'utf8',
      ),
    );
    expect((await areaflix.withdrawals(cpf)).withdrawals).toHaveLength(1);
  },
);

run(
  'repeating a merchant withdrawal request returns the first one instead of a conflict',
  async () => {
    const { user, platform } = await owner(
      `LOJA${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    );
    const key = `platform:${platform.id}`;
    await db!.integrationMerchant.create({
      data: {
        integrationKey: key,
        externalMerchantId: 'm1',
        legalName: 'Loja',
        userId: user.id,
      },
    });
    const service = new IntegrationFinanceService(db as never);
    const input = {
      grossAmountCents: 50000,
      pixKey: 'pix',
      requestId: crypto.randomUUID(),
    };
    const first = await service.requestWithdrawal(key, 'm1', input);
    expect(await service.requestWithdrawal(key, 'm1', input)).toEqual(first);
    expect(
      await db!.withdrawRequest.count({ where: { userId: user.id } }),
    ).toBe(1);
  },
);
