import { expect, mock } from 'bun:test';
import { AffiliateService } from '../../affiliate/affiliate.service';
import { CoproductionService } from '../../coproduction/coproduction.service';
import { withCoproduction } from '../../coproduction/coproduction.service';
import { settleFinalNet } from '../../platform-core/link-settlement';
import { PlatformFinanceService } from '../../unified-platform/finance/platform-finance.service';
import { InternalAtlasFinanceService } from '../../unified-platform/finance/legacy-atlas-finance.service';
import { LegacyPlatformPaymentCore } from '../../unified-platform/payments/legacy-platform-payment.core';
import { AtlasAffiliateService } from '../services/atlas-affiliate.service';
import {
  parseMigrationItems,
  runMigration,
} from '../services/atlas-affiliate-migration';
import { transferFromAtlasOwner } from '../services/atlas-wallet-transfer';
import { db, run } from '../../affiliate/tests/affiliate-fixture.test';

const cpf = () => {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const n of [10, 11]) {
    const sum = d.reduce((s, v, i) => s + v * (n - i), 0);
    d.push(((sum * 10) % 11) % 10);
  }
  return d.join('');
};
const mask = (v: string) =>
  v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');

async function setup() {
  const prisma = db!;
  process.env.JWT_SECRET = 'test-secret';
  // The tag is global: reuse the Atlas platform of this database (or create it) and start the
  // affiliate agreement from scratch, so each scenario sees an empty list.
  let platform = await prisma.platform.findUnique({ where: { tag: 'ATLAS' } });
  if (!platform) {
    const creator = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@local.test`,
        name: 'Dono Atlas',
        password: 'x',
        clientStatus: 'APPROVED',
        wallet: { create: {} },
      },
    });
    platform = await prisma.platform.create({
      data: { tag: 'ATLAS', name: 'Atlas', ownerUserId: creator.id },
    });
  }
  const owner = await prisma.user.findUniqueOrThrow({
    where: { id: platform.ownerUserId },
  });
  await prisma.affiliateAgreement.deleteMany({
    where: { productId: platform.id },
  });
  await prisma.affiliateAgreementRevision.deleteMany({
    where: { productId: platform.id },
  });
  await prisma.balanceLog.create({
    data: {
      userId: owner.id,
      action: 'TEST_FUNDS',
      source: 'TEST',
      balanceDelta: 500,
      lockedDelta: 0,
    },
  });
  const ownerStart = Number(
    (await prisma.wallet.findUniqueOrThrow({ where: { userId: owner.id } }))
      .balance,
  );
  const finance = new PlatformFinanceService(prisma as never);
  const email = { sendPasswordReset: mock(async () => undefined) };
  const jwt = { signAsync: mock(async () => 'token') };
  const affiliates = new AffiliateService(
    prisma as never,
    new CoproductionService(prisma as never),
  );
  const atlas = new AtlasAffiliateService(
    prisma as never,
    finance,
    affiliates,
    email as never,
    jwt as never,
  );
  const person = (over: Record<string, unknown> = {}) => ({
    name: 'Ana Afiliada',
    email: `${crypto.randomUUID()}@Local.test`,
    cpf: mask(cpf()),
    percentageBps: 1000,
    ...over,
  });
  const wallet = async (id: string) => {
    const w = await prisma.wallet.findUniqueOrThrow({ where: { userId: id } });
    return {
      balance: w.balance.toFixed(2),
      locked: w.lockedBalance.toFixed(2),
    };
  };
  return {
    prisma,
    owner,
    ownerStart,
    platform,
    finance,
    email,
    atlas,
    affiliates,
    person,
    wallet,
  };
}

run(
  'PUT affiliates is an idempotent ensure of account and native agreement',
  async () => {
    const s = await setup();
    const p = s.person();
    const first = await s.atlas.ensureAffiliate(p);
    expect(first).toMatchObject({ created: true, percentageBps: 1000 });
    expect(first.code).toMatch(/^[A-Za-z0-9_-]{3,40}$/);
    const user = await s.prisma.user.findUniqueOrThrow({
      where: { id: first.userId },
    });
    expect(user).toMatchObject({
      clientStatus: 'APPROVED',
      isActive: true,
      cpf: p.cpf.replace(/\D/g, ''),
      email: p.email.toLowerCase(),
    });
    expect(await s.wallet(user.id)).toEqual({
      balance: '0.00',
      locked: '0.00',
    });
    expect(s.email.sendPasswordReset).toHaveBeenCalledTimes(1);
    const agreement = () =>
      s.prisma.affiliateAgreement.findUniqueOrThrow({
        where: {
          product_productId: {
            product: 'plataformas',
            productId: s.platform.id,
          },
        },
      });
    expect((await agreement()).version).toBe(1);
    // same person by masked/unmasked CPF and upper-case e-mail: no new account, no new revision
    const again = await s.atlas.ensureAffiliate({
      ...p,
      cpf: p.cpf.replace(/\D/g, ''),
      email: p.email.toUpperCase(),
    });
    expect(again).toMatchObject({
      userId: first.userId,
      code: first.code,
      created: false,
    });
    expect((await agreement()).version).toBe(1);
    expect(s.email.sendPasswordReset).toHaveBeenCalledTimes(1);
    // another percentage updates the same entry in place
    const updated = await s.atlas.ensureAffiliate({
      ...p,
      percentageBps: 2500,
    });
    expect(updated).toMatchObject({
      code: first.code,
      percentageBps: 2500,
      created: false,
    });
    const saved = await agreement();
    expect(saved.version).toBe(2);
    expect(saved.affiliates).toEqual([
      { userId: first.userId, percentageBps: 2500 },
    ]);
    expect(
      await s.prisma.affiliateAgreementRevision.count({
        where: { productId: s.platform.id },
      }),
    ).toBe(2);
    // a second person coexists: affiliates never split one sale, so each one may take up to 100%
    const other = await s.atlas.ensureAffiliate(
      s.person({ percentageBps: 7500 }),
    );
    expect(other.code).not.toBe(first.code);
    await expect(
      s.atlas.ensureAffiliate({ ...p, percentageBps: 10001 }),
    ).rejects.toThrow('Percentual');
    expect((await agreement()).affiliates).toHaveLength(2);
    // CPF of one account with the e-mail of another is a conflict
    await expect(
      s.atlas.ensureAffiliate({
        ...s.person(),
        cpf: p.cpf,
        email: (
          await s.prisma.user.findUniqueOrThrow({ where: { id: other.userId } })
        ).email,
      }),
    ).rejects.toThrow('contas diferentes');
  },
);

run(
  'existing accounts must already be approved clients to become affiliates',
  async () => {
    const s = await setup();
    const p = s.person();
    const existing = await s.prisma.user.create({
      data: {
        email: p.email.toLowerCase(),
        name: 'Pendente',
        password: 'x',
        cpf: p.cpf.replace(/\D/g, ''),
        clientStatus: 'PENDING',
      } as never,
    });
    await expect(s.atlas.ensureAffiliate(p)).rejects.toMatchObject({
      response: { code: 'AFFILIATE_ACCOUNT_NOT_ELIGIBLE' },
    });
    expect(existing.id).toBeDefined();
  },
);

run(
  'commission goes straight to the affiliate wallet and shows in receipts; refund reverses',
  async () => {
    const s = await setup();
    const p = s.person({ percentageBps: 1000 });
    const aff = await s.atlas.ensureAffiliate(p);
    const core = new LegacyPlatformPaymentCore(
      s.prisma as never,
      undefined,
      'ATLAS',
      {} as never,
    ) as any;
    const attribution = await core.affiliateAttribution(
      { id: s.platform.id, tag: 'ATLAS', ownerUserId: s.owner.id },
      { tracking: { aff: aff.code }, email: 'comprador@example.com' },
      { netCents: 10000 },
      100,
    );
    expect(attribution.tracking).toEqual({ aff: aff.code });
    expect(attribution.financialSnapshot.coproduction.affiliate).toMatchObject({
      userId: aff.userId,
      percentageBps: 1000,
    });
    // unknown code: sale untouched, no error
    const none = await core.affiliateAttribution(
      { id: s.platform.id, tag: 'ATLAS', ownerUserId: s.owner.id },
      { tracking: { aff: 'nonexistent1' }, email: 'comprador@example.com' },
      { netCents: 10000 },
      100,
    );
    expect(none.financialSnapshot).toEqual({ netCents: 10000 });
    const row = await s.prisma.transaction.create({
      data: {
        userId: s.owner.id,
        amount: 105,
        netAmount: 100,
        status: 'PENDING',
        settlementBasis: 'FINAL_NET',
        platformTag: 'ATLAS',
        description: 'DOMAIN exemplo.com [TENANT:ATLAS]',
        domPaymentId: `dom-${crypto.randomUUID()}`,
        customerEmail: 'comprador@example.com',
        tracking: attribution.tracking,
        financialSnapshot: attribution.financialSnapshot,
      } as never,
    });
    const settle = (status: 'COMPLETED' | 'REFUNDED') =>
      s.prisma.$transaction(async (tx) =>
        settleFinalNet(
          tx,
          await tx.transaction.findUniqueOrThrow({ where: { id: row.id } }),
          status,
          'LOCAL_TEST',
        ),
      );
    await settle('COMPLETED');
    expect(await s.wallet(aff.userId)).toEqual({
      balance: '10.00',
      locked: '0.00',
    });
    const receipts = await s.atlas.receipts({ cpf: p.cpf });
    expect(receipts.total).toBe(1);
    expect(receipts.summary).toEqual({ credited: 10, locked: 0, reversed: 0 });
    expect(receipts.items[0]).toMatchObject({
      transactionId: row.id,
      paymentRef: row.domPaymentId,
      amount: 10,
      state: 'AVAILABLE',
      isRenewal: false,
      description: 'DOMAIN exemplo.com',
    });
    expect(JSON.stringify(receipts)).not.toContain('comprador');
    // other platforms and unknown people never show up
    expect(
      (await s.atlas.receipts({ email: 'ninguem@local.test' })).items,
    ).toEqual([]);
    expect(
      (
        await s.atlas.receipts({
          userId: aff.userId,
          startDate: '2000-01-01',
          endDate: '2000-01-02',
        })
      ).total,
    ).toBe(0);
    await settle('REFUNDED');
    expect(await s.wallet(aff.userId)).toEqual({
      balance: '0.00',
      locked: '0.00',
    });
    expect((await s.atlas.receipts({ userId: aff.userId })).summary).toEqual({
      credited: 0,
      locked: 0,
      reversed: 10,
    });
    void withCoproduction;
  },
);

run(
  'withdrawal validates and reserves the affiliate wallet; wallet-credit is idempotent',
  async () => {
    const s = await setup();
    const person = s.person();
    const credit = {
      ...person,
      amount: 150,
      referenceId: `ref-${crypto.randomUUID()}`,
      description: 'Venda de exclusividade',
    };
    const first = await s.atlas.creditWallet(credit);
    expect(first.balance).toBe(150);
    const replay = await s.atlas.creditWallet(credit);
    expect(replay).toEqual(first);
    expect(await s.wallet(s.owner.id)).toEqual({
      balance: (s.ownerStart - 150).toFixed(2),
      locked: '0.00',
    });
    await expect(
      s.atlas.creditWallet({ ...credit, amount: 151 }),
    ).rejects.toThrow('outra operação');
    await expect(
      s.atlas.creditWallet({
        ...credit,
        referenceId: 'big-' + crypto.randomUUID(),
        amount: s.ownerStart - 149,
      }),
    ).rejects.toMatchObject({
      response: { code: 'OWNER_BALANCE_INSUFFICIENT' },
    });
    const logs = await s.prisma.balanceLog.findMany({
      where: {
        source: 'ATLAS_WALLET_CREDIT',
        metadata: { path: ['referenceId'], equals: credit.referenceId },
      },
    });
    expect(
      logs.every((l) => l.platformTag === 'ATLAS' && l.nature === 'TRANSFER'),
    ).toBe(true);
    expect(logs).toHaveLength(2);
    // concurrent same reference applies once
    const ref = {
      ...credit,
      referenceId: `race-${crypto.randomUUID()}`,
      amount: 10,
    };
    await Promise.all([
      s.atlas.creditWallet(ref),
      s.atlas.creditWallet(ref),
      s.atlas.creditWallet(ref),
    ]);
    expect(await s.wallet(s.owner.id)).toEqual({
      balance: (s.ownerStart - 160).toFixed(2),
      locked: '0.00',
    });

    const withdrawals = new InternalAtlasFinanceService(
      s.prisma as never,
      s.finance,
    );
    const body = { cpf: person.cpf, pixKey: 'chave@pix.com' };
    await expect(
      withdrawals.requestWithdraw({ ...body, amount: 500 }),
    ).rejects.toThrow('Saldo insuficiente');
    const w = await withdrawals.requestWithdraw({
      ...body,
      amount: 100,
      idempotencyKey: 'w1',
    });
    expect(w.success).toBe(true);
    const userId = (
      await s.prisma.user.findFirstOrThrow({
        where: { cpf: person.cpf.replace(/\D/g, '') },
      })
    ).id;
    expect(await s.wallet(userId)).toEqual({
      balance: '160.00',
      locked: '100.00',
    });
    expect(
      (
        await withdrawals.requestWithdraw({
          ...body,
          amount: 100,
          idempotencyKey: 'w1',
        })
      ).id,
    ).toBe(w.id);
    expect(await s.wallet(userId)).toEqual({
      balance: '160.00',
      locked: '100.00',
    });
    await expect(
      withdrawals.requestWithdraw({ ...body, amount: 100 }),
    ).rejects.toThrow('Saldo insuficiente');
    const summary = await withdrawals.summary(person.cpf);
    expect(summary).toMatchObject({
      userExists: true,
      availableBalance: 60,
      lockedBalance: 100,
    });
  },
);

run(
  'balance migration credits each affiliate once, outside the affiliate agreement',
  async () => {
    const s = await setup();
    const p = s.person();
    const items = parseMigrationItems([
      { name: p.name, email: p.email, cpf: p.cpf, amount: 33.33 },
    ]);
    const migration = {
      ownerUserId: s.owner.id,
      ownerAvailable: async () =>
        (
          await s.prisma.wallet.findUniqueOrThrow({
            where: { userId: s.owner.id },
          })
        ).balance,
      lookup: async () => null,
      ensureAccount: (item: any) => s.atlas.ensureAccount(item),
      transfer: (input: any) =>
        transferFromAtlasOwner(s.prisma as never, {
          kind: 'ATLAS_AFFILIATE_MIGRATION',
          fromUserId: s.owner.id,
          ...input,
        }),
    };
    const dry = await runMigration(migration, items, false);
    expect(dry.outcomes[0].status).toBe('DRY_RUN');
    expect(await s.prisma.user.count({ where: { cpf: items[0].cpf } })).toBe(0);
    const first = await runMigration(migration, items, true);
    const second = await runMigration(migration, items, true);
    expect(first.outcomes[0].status).toBe('APPLIED');
    expect(second.outcomes[0].status).toBe('ALREADY_APPLIED');
    const userId = first.outcomes[0].userId!;
    expect(await s.wallet(userId)).toEqual({
      balance: '33.33',
      locked: '0.00',
    });
    expect(await s.wallet(s.owner.id)).toEqual({
      balance: (s.ownerStart - 33.33).toFixed(2),
      locked: '0.00',
    });
    const logs = await s.prisma.balanceLog.findMany({
      where: {
        source: 'ATLAS_AFFILIATE_MIGRATION',
        metadata: {
          path: ['referenceId'],
          equals: `atlas-affiliate-migration:${items[0].cpf}`,
        },
      },
    });
    expect(logs.map((l) => [l.action, l.platformTag, l.nature]).sort()).toEqual(
      [
        ['ATLAS_AFFILIATE_MIGRATION_IN', 'ATLAS', 'TRANSFER'],
        ['ATLAS_AFFILIATE_MIGRATION_OUT', 'ATLAS', 'TRANSFER'],
      ],
    );
    expect(
      await s.prisma.affiliateAgreement.count({
        where: { productId: s.platform.id },
      }),
    ).toBe(0);
  },
);
