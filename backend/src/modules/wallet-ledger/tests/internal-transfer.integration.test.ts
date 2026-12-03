import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { removeWalletConsistencyGuard } from '../../../../tests/wallet-guard-fixture';
import { CreateTransferUseCase } from '../../../application/use-cases/transfer/create-transfer.use-case';

const url = process.env.COPRODUCTION_TEST_DATABASE_URL;
if (
  url &&
  !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)
) {
  throw new Error('Tests require a local isolated database');
}
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
beforeAll(async () => {
  if (!url) return;
  // The wallet trigger lives only in the migration (db push does not create it): apply the real SQL file.
  const client = new Client({ connectionString: url });
  await client.connect();
  const sql = readFileSync(
    resolve(
      import.meta.dir,
      '../../../../prisma/migrations/20261031130000_balance_log_drives_wallet/migration.sql',
    ),
    'utf8',
  ).replace(
    /-- wallet-ledger-divergence-guard:begin[\s\S]*?-- wallet-ledger-divergence-guard:end/,
    '',
  );
  await removeWalletConsistencyGuard(client);
  await client.query(sql);
  await client.end();
});
afterAll(async () => {
  await db?.$disconnect();
});
const run = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 30000);

const newUser = async (
  balance: string,
  extra: Record<string, unknown> = {},
) => {
  const user = await db!.user.create({
    data: {
      email: `${crypto.randomUUID()}@local.test`,
      name: 'Transfer Test',
      password: 'x',
      role: 'USER',
      ...extra,
    },
  });
  await db!.wallet.create({ data: { userId: user.id } });
  if (Number(balance) > 0)
    await db!.balanceLog.create({
      data: {
        userId: user.id,
        action: 'SEED',
        source: 'TEST',
        balanceDelta: balance,
        lockedDelta: 0,
      },
    });
  return user;
};
const useCase = () => new CreateTransferUseCase(db as never);
const balanceOf = async (userId: string) =>
  Number((await db!.wallet.findUniqueOrThrow({ where: { userId } })).balance);

run('transfers by e-mail, CPF and CNPJ without fee', async () => {
  const digits = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
  const cpfDigits = digits(11);
  const cnpjDigits = digits(14);
  const cpf = cpfDigits.replace(
    /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
    '$1.$2.$3-$4',
  );
  const cnpj = cnpjDigits.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    '$1.$2.$3/$4-$5',
  );
  const sender = await newUser('100.00');
  const byEmail = await newUser('0');
  const byCpf = await newUser('0', { cpf });
  const byCnpj = await newUser('0', { cnpj });
  await useCase().execute(sender.id, {
    destinatario: byEmail.email.toUpperCase(),
    valor: 10,
  });
  await useCase().execute(sender.id, {
    destinatario: cpfDigits,
    valor: 20,
  });
  await useCase().execute(sender.id, {
    destinatario: cnpjDigits,
    valor: 30.5,
  });
  expect(await balanceOf(sender.id)).toBe(39.5);
  expect(await balanceOf(byEmail.id)).toBe(10);
  expect(await balanceOf(byCpf.id)).toBe(20);
  expect(await balanceOf(byCnpj.id)).toBe(30.5);
  const logs = await db!.balanceLog.findMany({
    where: { userId: sender.id, action: 'TRANSFER_OUT' },
  });
  expect(logs).toHaveLength(3);
  expect(
    logs.every((l) => l.nature === 'TRANSFER' && l.platformTag === null),
  ).toBe(true);
});

run(
  'rejects insufficient available balance, self and unknown recipients',
  async () => {
    const sender = await newUser('50.00');
    await db!.balanceLog.create({
      data: {
        userId: sender.id,
        action: 'LOCK',
        source: 'TEST',
        balanceDelta: 0,
        lockedDelta: 40,
      },
    });
    const other = await newUser('0');
    await expect(
      useCase().execute(sender.id, { destinatario: other.email, valor: 10.01 }),
    ).rejects.toThrow('Saldo insuficiente');
    await expect(
      useCase().execute(sender.id, { destinatario: sender.email, valor: 1 }),
    ).rejects.toThrow('própria conta');
    await expect(
      useCase().execute(sender.id, {
        destinatario: 'nobody@nowhere.test',
        valor: 1,
      }),
    ).rejects.toThrow('não encontrada');
    expect(await balanceOf(sender.id)).toBe(50);
  },
);

run('concurrent transfers never overdraw the sender', async () => {
  const sender = await newUser('100.00');
  const other = await newUser('0');
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () =>
      useCase().execute(sender.id, { destinatario: other.email, valor: 40 }),
    ),
  );
  expect(results.filter((r) => r.status === 'fulfilled').length).toBe(2);
  expect(await balanceOf(sender.id)).toBe(20);
  expect(await balanceOf(other.id)).toBe(80);
});
