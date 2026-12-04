/**
 * Script: backfill-platform-machines.ts
 *
 * Importa os seriais de `MACHINE_SERIALS` (PlatformIntegration) para o registro `PlatformMachine`
 * como ASSIGNED à plataforma configurada, com evento `BACKFILL`.
 *
 * Idempotente: serial já presente no registro (qualquer status) é preservado e ignorado. Serial
 * repetido em mais de uma plataforma é ambíguo e fica de fora (reporte e resolva à mão).
 * Padrão é simulação; para gravar passe `--apply`. Depois de gravar, a chave MACHINE_SERIALS vira
 * dispensável (o leitor só a usa como fallback para seriais ausentes da tabela).
 *
 * Uso (a partir de backend/): bun scripts/backfill-platform-machines.ts [--apply]
 * Variáveis de ambiente: DATABASE_URL, PLATFORM_CONFIG_ENCRYPTION_KEY (se os valores forem cifrados).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { decryptPlatformSecret } from '../src/modules/platform-integrations/platform-secrets';

const apply = process.argv.includes('--apply');
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL não configurado');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main() {
  const rows = await prisma.platformIntegration.findMany({
    where: { key: 'MACHINE_SERIALS' },
    include: { platform: { select: { id: true, tag: true } } },
  });
  const owners = new Map<string, Set<string>>();
  for (const row of rows) {
    const value = row.encryptedValue
      ? decryptPlatformSecret(row.encryptedValue)
      : row.url;
    for (const raw of (value ?? '').split(',')) {
      const serial = raw.trim().toUpperCase();
      if (!serial) continue;
      owners.set(
        serial,
        (owners.get(serial) ?? new Set()).add(row.platform.id),
      );
    }
  }
  const platformIds = new Map(rows.map((r) => [r.platform.id, r.platform.tag]));
  const existing = new Set(
    (
      await prisma.platformMachine.findMany({
        where: { serial: { in: [...owners.keys()] } },
        select: { serial: true },
      })
    ).map((m) => m.serial),
  );

  let created = 0;
  let skipped = 0;
  let ambiguous = 0;
  for (const [serial, platforms] of owners) {
    if (existing.has(serial)) {
      skipped++;
      continue;
    }
    if (platforms.size !== 1) {
      ambiguous++;
      console.warn(
        `Ambíguo (ignorado): ${serial} em ${[...platforms].map((id) => platformIds.get(id)).join(', ')}`,
      );
      continue;
    }
    const [platformId] = [...platforms];
    console.log(
      `${apply ? 'Importando' : 'Importaria'} ${serial} -> ${platformIds.get(platformId)}`,
    );
    created++;
    if (!apply) continue;
    await prisma.platformMachine.create({
      data: {
        serial,
        platformId,
        status: 'ASSIGNED',
        assignedAt: new Date(),
        events: {
          create: {
            type: 'BACKFILL',
            toPlatformId: platformId,
            metadata: { source: 'MACHINE_SERIALS' },
          },
        },
      },
    });
  }
  console.log(
    `${apply ? 'Gravado' : 'Simulação'}: ${created} novos, ${skipped} já existentes, ${ambiguous} ambíguos.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
