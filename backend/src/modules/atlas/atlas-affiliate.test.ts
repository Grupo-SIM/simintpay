import { expect, mock, test } from 'bun:test';
import { ConflictException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AtlasCheckoutCreditCardDto,
  AtlasCheckoutPixDto,
} from './dtos/atlas-checkout.dto';
import { AtlasEnsureAffiliateDto } from './dtos/atlas-affiliate.dto';
import { AtlasAffiliateService } from './services/atlas-affiliate.service';
import { transferFromAtlasOwner } from './services/atlas-wallet-transfer';
import { InternalAtlasFinanceService } from '../unified-platform/finance/legacy-atlas-finance.service';
import { LegacyPlatformPaymentCore } from '../unified-platform/payments/legacy-platform-payment.core';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const pix = {
  price: 10,
  document: '52998224725',
  document_type: 'CPF',
  email: 'buyer@example.com',
  name: 'Maria Silva',
};
const validate = (type: any, value: unknown) =>
  pipe.transform(value, { type: 'body', metatype: type });

test('Atlas checkout bodies accept tracking.aff and still reject unknown fields', async () => {
  const body = await validate(AtlasCheckoutPixDto, {
    ...pix,
    tracking: { aff: 'abc12345' },
  });
  expect(body.tracking).toEqual({ aff: 'abc12345' });
  expect(await validate(AtlasCheckoutPixDto, pix)).not.toHaveProperty(
    'tracking',
  );
  await expect(
    validate(AtlasCheckoutPixDto, { ...pix, other: 1 }),
  ).rejects.toThrow();
  await expect(
    validate(AtlasCheckoutCreditCardDto, {
      ...pix,
      holder_name: 'M',
      token: 't',
      bin: '424242',
      brand: 'visa',
      installments: 1,
      tracking: { aff: 'abc12345' },
    }),
  ).resolves.toBeDefined();
});

test('affiliate ensure body validates CPF, e-mail and basis points', async () => {
  const ok = {
    name: ' Ana ',
    email: 'ana@example.com',
    cpf: '529.982.247-25',
    percentageBps: 1000,
  };
  expect((await validate(AtlasEnsureAffiliateDto, ok)).name).toBe('Ana');
  for (const bad of [
    { cpf: '111.111.111-11' },
    { percentageBps: 0 },
    { percentageBps: 10001 },
    { percentageBps: 10.5 },
    { email: 'x' },
  ])
    await expect(
      validate(AtlasEnsureAffiliateDto, { ...ok, ...bad }),
    ).rejects.toThrow();
});

test('legacy attribution without a valid code leaves snapshot and tracking untouched', async () => {
  const prisma = { $queryRaw: mock(async () => []) };
  const core = new LegacyPlatformPaymentCore(
    prisma as never,
    undefined,
    'ATLAS',
    {} as never,
  ) as any;
  const snapshot = { netCents: 900 };
  for (const tracking of [undefined, {}, { aff: 'x' }, { ref: 'bad code!' }]) {
    const out = await core.affiliateAttribution(
      { id: 'p', tag: 'ATLAS', ownerUserId: 'owner' },
      { tracking, email: 'b@e.com' },
      snapshot,
      9,
    );
    expect(out).toEqual({ tracking: {}, financialSnapshot: snapshot });
  }
  expect(prisma.$queryRaw).not.toHaveBeenCalled();
});

function ledger(initial = { owner: 100, user: 0 }) {
  const logs: any[] = [];
  const balances: Record<string, number> = { ...initial };
  const wallet = (id: string) => ({
    userId: id,
    balance: new Prisma.Decimal(balances[id] ?? 0),
    lockedBalance: new Prisma.Decimal(0),
  });
  const tx: any = {
    wallet: {
      upsert: mock(async () => ({})),
      findUnique: async ({ where }: any) => wallet(where.userId),
      findUniqueOrThrow: async ({ where }: any) => wallet(where.userId),
    },
    balanceLog: {
      findFirst: async ({ where }: any) =>
        logs.find(
          (l) =>
            l.userId === where.userId &&
            l.action === where.action &&
            l.metadata.referenceId === where.metadata.equals,
        ) ?? null,
      findFirstOrThrow: async ({ where }: any) =>
        logs.find(
          (l) =>
            l.userId === where.userId &&
            l.action === where.action &&
            l.metadata.referenceId === where.metadata.equals,
        ),
      create: mock(async ({ data }: any) => {
        const row = { id: `log${logs.length}`, ...data };
        logs.push(row);
        balances[data.userId] =
          (balances[data.userId] ?? 0) + Number(data.balanceDelta);
        return row;
      }),
    },
    $executeRaw: mock(async () => 1),
  };
  return { logs, db: { $transaction: async (fn: any) => fn(tx) } as any };
}
const transfer = (db: any, over: Record<string, unknown> = {}) =>
  transferFromAtlasOwner(db, {
    kind: 'ATLAS_WALLET_CREDIT',
    fromUserId: 'owner',
    toUserId: 'user',
    amount: '40.00',
    referenceId: 'ref-1',
    description: 'Venda',
    ...over,
  } as never);

test('owner transfer writes both sides once and replays idempotently', async () => {
  const { logs, db } = ledger();
  const first = await transfer(db);
  expect(first.applied).toBe(true);
  expect(first.balance.toFixed(2)).toBe('40.00');
  expect(
    logs.map((l) => [l.userId, l.action, l.nature, l.platformTag]),
  ).toEqual([
    ['owner', 'ATLAS_WALLET_CREDIT_OUT', 'TRANSFER', 'ATLAS'],
    ['user', 'ATLAS_WALLET_CREDIT_IN', 'TRANSFER', 'ATLAS'],
  ]);
  expect(logs.map((l) => Number(l.balanceDelta))).toEqual([-40, 40]);
  const replay = await transfer(db);
  expect(replay).toMatchObject({ id: first.id, applied: false });
  expect(logs).toHaveLength(2);
  await expect(transfer(db, { amount: '41.00' })).rejects.toBeInstanceOf(
    ConflictException,
  );
  await expect(transfer(db, { toUserId: 'other' })).rejects.toBeInstanceOf(
    ConflictException,
  );
});

test('owner transfer refuses when the owner balance does not cover it', async () => {
  const { logs, db } = ledger({ owner: 10, user: 0 });
  await expect(transfer(db)).rejects.toMatchObject({
    response: { code: 'OWNER_BALANCE_INSUFFICIENT' },
  });
  expect(logs).toHaveLength(0);
  await expect(transfer(db, { amount: '0' })).rejects.toThrow();
  await expect(transfer(db, { amount: '1.005' })).rejects.toThrow();
  await expect(transfer(db, { toUserId: 'owner' })).rejects.toThrow();
});

function accountService(users: { id: string; email: string; cpf?: string }[]) {
  const created: any[] = [];
  const prisma: any = {
    user: {
      findMany: async ({ where }: any) =>
        users.filter(
          (u) => u.email === where.email.equals && created.length === 0,
        ),
      findUniqueOrThrow: async ({ where }: any) => ({
        id: where.id,
        isActive: true,
        isPurged: false,
      }),
      create: async ({ data }: any) => {
        created.push(data);
        return { id: 'new', ...data };
      },
    },
    $transaction: async (fn: any) => fn(prisma),
  };
  const finance: any = {
    resolveAccountIds: async ({ document }: any) =>
      users.filter((u) => u.cpf === document).map((u) => u.id),
  };
  const email = { sendPasswordReset: mock(async () => undefined) };
  const jwt = { signAsync: mock(async () => 'token') };
  return {
    created,
    email,
    service: new AtlasAffiliateService(
      prisma,
      finance,
      {} as never,
      email as never,
      jwt as never,
    ),
  };
}
const person = { name: 'Ana', email: 'Ana@Example.com', cpf: '529.982.247-25' };

test('account ensure: new account is approved, unlocked by link only and mailed after commit', async () => {
  process.env.JWT_SECRET = 'test-secret';
  const { service, created, email } = accountService([]);
  const result = await service.ensureAccount(person);
  expect(result).toEqual({ userId: 'new', created: true });
  expect(created[0]).toMatchObject({
    email: 'ana@example.com',
    cpf: '52998224725',
    clientStatus: 'APPROVED',
    isActive: true,
    wallet: { create: {} },
  });
  expect(created[0].password).not.toBe('');
  expect(email.sendPasswordReset).toHaveBeenCalledTimes(1);
});

test('account ensure: existing account is reused by CPF or e-mail and never mailed', async () => {
  const byCpf = accountService([
    { id: 'u1', email: 'other@example.com', cpf: '52998224725' },
  ]);
  expect(await byCpf.service.ensureAccount(person)).toEqual({
    userId: 'u1',
    created: false,
  });
  const byEmail = accountService([{ id: 'u2', email: 'ana@example.com' }]);
  expect(await byEmail.service.ensureAccount(person)).toEqual({
    userId: 'u2',
    created: false,
  });
  expect(byCpf.email.sendPasswordReset).not.toHaveBeenCalled();
  expect(byEmail.created).toHaveLength(0);
});

test('account ensure: CPF and e-mail of different accounts are a conflict', async () => {
  const { service, created } = accountService([
    { id: 'u1', email: 'ana@example.com' },
    { id: 'u2', email: 'x@example.com', cpf: '52998224725' },
  ]);
  await expect(service.ensureAccount(person)).rejects.toBeInstanceOf(
    ConflictException,
  );
  expect(created).toHaveLength(0);
});

test('Atlas withdrawal reserves the real wallet (no historical exemption)', async () => {
  const finance = {
    resolveAccountIds: async () => ['affiliate'],
    createWithdrawal: mock(async () => ({ id: 'w1' })),
  };
  const service = new InternalAtlasFinanceService(
    {} as never,
    finance as never,
  );
  const out = await service.requestWithdraw({
    cpf: '52998224725',
    amount: 200,
    pixKey: ' key ',
    idempotencyKey: 'k1',
  });
  expect(out).toMatchObject({ success: true, id: 'w1' });
  expect(finance.createWithdrawal.mock.calls[0][0]).toMatchObject({
    userId: 'affiliate',
    platform: 'ATLAS',
    reserveWallet: true,
    grossAmount: 200,
    pixKey: 'key',
    integrationRequestId: 'atlas:affiliate:k1',
  });
  await expect(
    service.requestWithdraw({
      cpf: '1',
      amount: 200,
      pixKey: 'k',
      idempotencyKey: 'bad key',
    }),
  ).rejects.toThrow('idempotencyKey');
});
