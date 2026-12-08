/**
 * Moves the affiliate balances the Atlas exported into each affiliate's own SimIntPay wallet.
 *
 *   bun scripts/migrate-atlas-affiliate-balances.ts <balances.json>                      (dry-run)
 *   bun scripts/migrate-atlas-affiliate-balances.ts <balances.json> --apply --confirm-host=<db host>
 *
 * The file is `[{ "name", "email", "cpf", "amount" }]` with `amount` in reais. Default is a dry-run
 * that only reads. `--apply` ensures each account (like PUT /internal/atlas/finance/affiliates, but
 * without joining the affiliate agreement), then, per item and atomically, debits the Atlas owner
 * wallet and credits the affiliate (BalanceLog ATLAS_AFFILIATE_MIGRATION_OUT/_IN, platformTag ATLAS).
 * Idempotent by CPF: running twice never credits twice. The password definition link is e-mailed to
 * every created account (needs JWT_SECRET and SMTP_*). Never run against a remote/shared database
 * without explicit authorization.
 */
import { readFileSync } from 'node:fs';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { JwtService } from '@nestjs/jwt';
import { EmailService } from '../src/infrastructure/email/email.service';
import { AtlasAffiliateService } from '../src/modules/atlas/services/atlas-affiliate.service';
import {
  parseMigrationItems,
  runMigration,
} from '../src/modules/atlas/services/atlas-affiliate-migration';
import { transferFromAtlasOwner } from '../src/modules/atlas/services/atlas-wallet-transfer';
import { PlatformFinanceService } from '../src/modules/unified-platform/finance/platform-finance.service';

const file = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
const apply = process.argv.includes('--apply');
const url = process.env.DATABASE_URL;
if (!file)
  throw new Error('Usage: <balances.json> [--apply --confirm-host=<host>]');
if (!url) throw new Error('DATABASE_URL is required');
const host = new URL(url).hostname;
if (apply && !process.argv.includes(`--confirm-host=${host}`))
  throw new Error(`--apply needs --confirm-host=${host}`);

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const finance = new PlatformFinanceService(db as never);
const accounts = new AtlasAffiliateService(
  db as never,
  finance,
  {} as never,
  new EmailService(),
  new JwtService({}),
);

async function main() {
  const items = parseMigrationItems(JSON.parse(readFileSync(file!, 'utf8')));
  const platform = await db.platform.findUnique({ where: { tag: 'ATLAS' } });
  if (!platform) throw new Error('Plataforma ATLAS não encontrada');
  console.log(
    `database host: ${host} (${apply ? 'APPLY' : 'dry-run'}), ${items.length} item(ns)`,
  );
  const report = await runMigration(
    {
      ownerUserId: platform.ownerUserId,
      ownerAvailable: async () => {
        const wallet = await db.wallet.findUnique({
          where: { userId: platform.ownerUserId },
        });
        return Prisma.Decimal.max(
          0,
          new Prisma.Decimal(wallet?.balance ?? 0).sub(
            wallet?.lockedBalance ?? 0,
          ),
        );
      },
      lookup: async (item) => {
        const ids = new Set([
          ...(
            await db.user.findMany({
              where: { email: { equals: item.email, mode: 'insensitive' } },
              select: { id: true },
            })
          ).map((user) => user.id),
          ...(await finance.resolveAccountIds({
            document: item.cpf,
            allowCnpj: false,
          })),
        ]);
        if (ids.size > 1)
          throw new Error('CPF e e-mail pertencem a contas diferentes');
        return [...ids][0] ?? null;
      },
      ensureAccount: (item) => accounts.ensureAccount(item),
      transfer: (input) =>
        transferFromAtlasOwner(db, {
          kind: 'ATLAS_AFFILIATE_MIGRATION',
          fromUserId: platform.ownerUserId,
          ...input,
        }),
    },
    items,
    apply,
  );
  for (const row of report.outcomes)
    console.log(
      `${row.index}\t${row.status}\t${row.amount}\t${row.email}\t${row.detail ?? ''}`,
    );
  console.log(
    `total ${report.total}; owner available ${report.ownerAvailable}; ${apply ? 'applied' : 'nothing written (dry-run)'}`,
  );
  if (report.outcomes.some((row) => row.status === 'FAILED'))
    process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
