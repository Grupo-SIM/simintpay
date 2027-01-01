import { Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;

export const MAX_AFFILIATE_NAME_CODES = 100;
const CODE = /^[A-Za-z0-9_-]{3,40}$/;

/** Repeatable and/or comma-separated `code` values; invalid ones are dropped, the rest deduplicated (max 100). */
export function parseAffiliateCodes(raw: unknown): string[] {
  const values = (Array.isArray(raw) ? raw : [raw]).filter(
    (v): v is string => typeof v === 'string',
  );
  const codes = new Set<string>();
  for (const value of values)
    for (const part of value.split(',')) {
      const code = part.trim();
      if (CODE.test(code)) codes.add(code);
    }
  return [...codes].slice(0, MAX_AFFILIATE_NAME_CODES);
}

/**
 * Display names of the active affiliates of one platform's affiliate agreement (platform level or one of
 * its offers), keyed by their public code. Nothing else about the person leaves here.
 */
export async function affiliateNames(
  db: Db,
  platformId: string,
  codes: string[],
): Promise<{ code: string; name: string }[]> {
  if (!codes.length) return [];
  return db.$queryRaw<{ code: string; name: string }[]>(Prisma.sql`
    SELECT DISTINCT c.code, u.name FROM "AffiliateCode" c
    JOIN "User" u ON u.id = c."userId"
    WHERE c."platformId" = ${platformId}
      AND c.code IN (${Prisma.join(codes)})
      AND u."isActive" AND NOT u."isPurged" AND u."clientStatus" = 'APPROVED'
      AND (
        c."userId" = (SELECT "ownerUserId" FROM "Platform" WHERE id = c."platformId")
        OR (c."offerId" IS NULL AND EXISTS (SELECT 1 FROM "AffiliateAgreement" a
          WHERE a.product = 'plataformas' AND a."productId" = c."platformId"
            AND a.affiliates @> jsonb_build_array(jsonb_build_object('userId', c."userId"))))
        OR (c."offerId" IS NOT NULL AND EXISTS (SELECT 1 FROM "AffiliateAgreement" a
          JOIN "Offer" o ON o.id = a."productId"
          JOIN "Platform" p ON p.tag = o."platformTag"
          WHERE a.product = 'ofertas' AND a."productId" = c."offerId" AND p.id = c."platformId"
            AND a.affiliates @> jsonb_build_array(jsonb_build_object('userId', c."userId"))))
      )
    ORDER BY c.code`);
}
