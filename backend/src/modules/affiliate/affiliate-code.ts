import { randomBytes } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { generateAffiliateCode } from './affiliate';

/** Stable per (platform, person, scope); created the first time the person joins that list. */
export async function ensureAffiliateCode(
  tx: Prisma.TransactionClient,
  platformId: string,
  userId: string,
  /** Null: the platform's code. */
  offerId: string | null = null,
): Promise<string> {
  const read = async () =>
    (
      await tx.$queryRaw<
        { code: string }[]
      >`SELECT code FROM "AffiliateCode" WHERE "platformId" = ${platformId} AND "userId" = ${userId} AND "offerId" IS NOT DISTINCT FROM ${offerId}::text`
    )[0]?.code;
  const existing = await read();
  if (existing) return existing;
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateAffiliateCode(randomBytes);
    const inserted =
      await tx.$executeRaw`INSERT INTO "AffiliateCode" ("platformId", "userId", "offerId", code) VALUES (${platformId}, ${userId}, ${offerId}, ${code}) ON CONFLICT DO NOTHING`;
    if (inserted) return code;
    // The conflict is either the code (try another) or the same person joining at the same time.
    const concurrent = await read();
    if (concurrent) return concurrent;
  }
  throw new ConflictException('Não foi possível gerar o código do afiliado');
}
