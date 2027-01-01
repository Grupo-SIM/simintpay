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

type ScopedCode = { code: string; offerId: string | null };

/**
 * The stored spelling of a code that arrived from a link. Storefronts and people change the letter
 * case of links; the sale compares it exactly. The exact code always wins, then the offer's own
 * scope; an ambiguous or unknown code is kept as it came and yields no commission.
 */
export function resolveAffiliateCode(
  code: string,
  offerId: string,
  known: readonly ScopedCode[],
): string {
  const scoped = known.filter(
    (k) => k.offerId === null || k.offerId === offerId,
  );
  if (scoped.some((k) => k.code === code)) return code;
  const similar = scoped.filter(
    (k) => k.code.toLowerCase() === code.toLowerCase(),
  );
  const own = similar.filter((k) => k.offerId === offerId);
  const matches = own.length ? own : similar;
  return matches.length === 1 ? matches[0].code : code;
}

/** Codes of the platform that may match these items, whatever their letter case. */
export async function similarAffiliateCodes(
  db: Pick<Prisma.TransactionClient, 'affiliateCode'>,
  platformId: string,
  items: readonly { offerId: string; affiliateCode?: string }[],
): Promise<ScopedCode[]> {
  const codes = items.flatMap((i) =>
    i.affiliateCode ? [i.affiliateCode] : [],
  );
  if (!codes.length) return [];
  return db.affiliateCode.findMany({
    where: {
      platformId,
      code: { in: codes, mode: 'insensitive' },
      OR: [{ offerId: null }, { offerId: { in: items.map((i) => i.offerId) } }],
    },
    select: { code: true, offerId: true },
  });
}
