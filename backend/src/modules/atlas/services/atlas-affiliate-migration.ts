import { Prisma } from '@prisma/client';
import { isValidDocument } from '../../../application/validators/is-document.validator';

export type MigrationItem = {
  name: string;
  email: string;
  cpf: string;
  /** Reais, positive, at most two decimals. */
  amount: number;
};

export type MigrationOutcome = {
  index: number;
  email: string;
  cpf: string;
  amount: string;
  /** DRY_RUN never writes; the other statuses come from an actual apply. */
  status: 'DRY_RUN' | 'APPLIED' | 'ALREADY_APPLIED' | 'FAILED';
  detail?: string;
  userId?: string;
};

export type MigrationDeps = {
  ownerUserId: string;
  /** Owner's withdrawable balance (`max(0, balance - locked)`), in reais. */
  ownerAvailable: () => Promise<Prisma.Decimal>;
  /** Existing account for this person, null when it would be created; throws on conflicting accounts. */
  lookup: (item: MigrationItem) => Promise<string | null>;
  ensureAccount: (item: MigrationItem) => Promise<{ userId: string }>;
  transfer: (input: {
    toUserId: string;
    amount: string;
    referenceId: string;
    description: string;
  }) => Promise<{ applied: boolean }>;
};

/** Idempotency reference of one person's balance: re-running the file never credits twice. */
export const migrationReference = (cpf: string) =>
  `atlas-affiliate-migration:${cpf.replace(/\D/g, '')}`;

/** Validates the exported file; every problem is reported at once with the item index. */
export function parseMigrationItems(raw: unknown): MigrationItem[] {
  if (!Array.isArray(raw) || !raw.length)
    throw new Error('O arquivo deve conter uma lista não vazia');
  const problems: string[] = [];
  const cpfs = new Set<string>();
  const emails = new Set<string>();
  const items = raw.map((entry, index) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    const email =
      typeof row.email === 'string' ? row.email.trim().toLowerCase() : '';
    const cpf = typeof row.cpf === 'string' ? row.cpf.replace(/\D/g, '') : '';
    const amount = row.amount;
    const fail = (why: string) => problems.push(`item ${index}: ${why}`);
    if (!name) fail('name ausente');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('email inválido');
    if (cpf.length !== 11 || !isValidDocument(cpf)) fail('cpf inválido');
    if (
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !new Prisma.Decimal(amount).mul(100).isInteger()
    )
      fail('amount deve ser positivo com até 2 casas');
    if (cpfs.has(cpf)) fail('cpf repetido no arquivo');
    if (emails.has(email)) fail('email repetido no arquivo');
    cpfs.add(cpf);
    emails.add(email);
    return { name, email, cpf, amount: amount as number };
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return items;
}

/**
 * Debits the Atlas owner wallet and credits each affiliate wallet. Dry-run (default) only reads:
 * it reports who would be created and whether the owner covers the total. Apply refuses the whole
 * run when the owner does not cover the total, then handles item by item (each one atomic and
 * idempotent by CPF); a failing item is reported and does not stop the others.
 */
export async function runMigration(
  deps: MigrationDeps,
  items: MigrationItem[],
  apply: boolean,
): Promise<{
  outcomes: MigrationOutcome[];
  total: string;
  ownerAvailable: string;
}> {
  const total = items.reduce(
    (sum, item) => sum.add(new Prisma.Decimal(item.amount)),
    new Prisma.Decimal(0),
  );
  const available = await deps.ownerAvailable();
  const result = (outcomes: MigrationOutcome[]) => ({
    outcomes,
    total: total.toFixed(2),
    ownerAvailable: available.toFixed(2),
  });
  if (apply && available.lt(total))
    throw new Error(
      `Saldo do dono do Atlas (${available.toFixed(2)}) não cobre o total (${total.toFixed(2)}); nada foi alterado`,
    );
  const outcomes: MigrationOutcome[] = [];
  for (const [index, item] of items.entries()) {
    const base = {
      index,
      email: item.email,
      cpf: item.cpf,
      amount: new Prisma.Decimal(item.amount).toFixed(2),
    };
    try {
      if (!apply) {
        const userId = await deps.lookup(item);
        outcomes.push({
          ...base,
          status: 'DRY_RUN',
          detail: userId ? 'conta existente' : 'conta será criada',
          ...(userId ? { userId } : {}),
        });
        continue;
      }
      const { userId } = await deps.ensureAccount(item);
      if (userId === deps.ownerUserId)
        throw new Error('A conta do afiliado é a do dono do Atlas');
      const { applied } = await deps.transfer({
        toUserId: userId,
        amount: base.amount,
        referenceId: migrationReference(item.cpf),
        description: 'Migração do saldo de afiliado do Atlas',
      });
      outcomes.push({
        ...base,
        userId,
        status: applied ? 'APPLIED' : 'ALREADY_APPLIED',
      });
    } catch (error) {
      outcomes.push({
        ...base,
        status: 'FAILED',
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result(outcomes);
}
