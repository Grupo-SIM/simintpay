import { expect, mock, test } from 'bun:test';
import { Prisma } from '@prisma/client';
import {
  migrationReference,
  parseMigrationItems,
  runMigration,
  type MigrationDeps,
} from './services/atlas-affiliate-migration';

const row = (over: Record<string, unknown> = {}) => ({
  name: 'Ana',
  email: 'ANA@example.com',
  cpf: '529.982.247-25',
  amount: 12.5,
  ...over,
});

test('file parsing normalizes people and reports every problem with the item index', () => {
  expect(parseMigrationItems([row()])).toEqual([
    { name: 'Ana', email: 'ana@example.com', cpf: '52998224725', amount: 12.5 },
  ]);
  expect(() =>
    parseMigrationItems([
      row({ cpf: '111.111.111-11' }),
      row({ amount: 0.001 }),
      row({ amount: -1, email: 'x' }),
      row(),
      row({ email: 'other@example.com' }),
    ]),
  ).toThrow(
    /item 0: cpf inválido[\s\S]*item 1: amount[\s\S]*item 2: email inválido[\s\S]*item 4: cpf repetido/,
  );
  expect(() => parseMigrationItems([])).toThrow();
});

function deps(over: Partial<MigrationDeps> = {}) {
  const applied = new Set<string>();
  const d = {
    ownerUserId: 'owner',
    ownerAvailable: async () => new Prisma.Decimal(100),
    lookup: mock(async () => null),
    ensureAccount: mock(async () => ({ userId: 'u1' })),
    transfer: mock(async (input: { referenceId: string }) => {
      const applied1 = !applied.has(input.referenceId);
      applied.add(input.referenceId);
      return { applied: applied1 };
    }),
    ...over,
  } as MigrationDeps & { ensureAccount: any; transfer: any; lookup: any };
  return d;
}

test('dry-run reads only: never ensures accounts nor transfers', async () => {
  const d = deps();
  const report = await runMigration(d, parseMigrationItems([row()]), false);
  expect(report.outcomes[0]).toMatchObject({
    status: 'DRY_RUN',
    detail: 'conta será criada',
  });
  expect(report.total).toBe('12.50');
  expect(d.ensureAccount).not.toHaveBeenCalled();
  expect(d.transfer).not.toHaveBeenCalled();
});

test('apply transfers with a stable reference and a second run does not repeat it', async () => {
  const d = deps();
  const items = parseMigrationItems([row()]);
  const first = await runMigration(d, items, true);
  const second = await runMigration(d, items, true);
  expect(first.outcomes[0]).toMatchObject({ status: 'APPLIED', userId: 'u1' });
  expect(second.outcomes[0].status).toBe('ALREADY_APPLIED');
  expect(d.transfer.mock.calls[0][0]).toMatchObject({
    toUserId: 'u1',
    amount: '12.50',
    referenceId: migrationReference('529.982.247-25'),
  });
});

test('apply refuses everything when the owner does not cover the total', async () => {
  const d = deps({ ownerAvailable: async () => new Prisma.Decimal(10) });
  await expect(
    runMigration(d, parseMigrationItems([row()]), true),
  ).rejects.toThrow('não cobre');
  expect(d.ensureAccount).not.toHaveBeenCalled();
});

test('a failing item is reported and the next ones still run', async () => {
  let n = 0;
  const d = deps({
    ensureAccount: mock(async () => {
      if (n++ === 0) throw new Error('contas diferentes');
      return { userId: 'u2' };
    }),
  });
  const report = await runMigration(
    d,
    parseMigrationItems([
      row(),
      row({ email: 'b@example.com', cpf: '111.444.777-35' }),
    ]),
    true,
  );
  expect(report.outcomes.map((o) => o.status)).toEqual(['FAILED', 'APPLIED']);
});
