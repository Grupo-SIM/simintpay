import { Logger } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { checkoutSignals } from './checkout-tracking';

export type CheckoutClient = { ip: string | null; userAgent: string | null };
export type ClientRequest = {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
};

export function requestClient(req: ClientRequest): CheckoutClient {
  const agent = req.headers['user-agent'];
  return {
    ip: req.ip?.replace(/^::ffff:/, '') || null,
    userAgent: typeof agent === 'string' ? agent.slice(0, 512) : null,
  };
}

const logger = new Logger('CheckoutTracking');

/**
 * Remembers who is paying a checkout charge, so the server can later report its payment events. One
 * statement that writes nothing unless the offer or its platform has a pixel of any level (no IP is
 * kept otherwise). Never throws: tracking must not get in the way of a payment.
 */
export async function recordCheckoutContext(
  prisma: Pick<PrismaService, '$executeRaw'>,
  input: {
    transactionId: string;
    offerId: string;
    tracking?: unknown;
    client?: CheckoutClient;
  },
): Promise<void> {
  const { consent, isTest, contentId, isRenewal } = checkoutSignals(
    input.tracking,
  );
  if (isRenewal) return;
  try {
    await prisma.$executeRaw`INSERT INTO "CheckoutTrackingContext" ("transactionId", "platformId", "clientIp", "clientUserAgent", consent, "isTest", "contentId")
      SELECT ${input.transactionId}, p.id, ${input.client?.ip ?? null}, ${input.client?.userAgent ?? null}, ${consent}, ${isTest}, ${contentId}
      FROM "Offer" o JOIN "User" u ON u.id = o."ownerUserId" LEFT JOIN "Platform" fallback ON fallback.id = u."platformId"
      LEFT JOIN "Platform" p ON p.tag = upper(coalesce(o."platformTag", fallback.tag)) AND p."isActive" AND p.tag NOT IN ('GLOBAL', 'SIMINTPAY')
      WHERE o.id = ${input.offerId} AND EXISTS (SELECT 1 FROM "PixelConfig" c WHERE c."offerId" = o.id OR c."platformId" = p.id)
      ON CONFLICT DO NOTHING`;
  } catch (error) {
    logger.warn(
      `Contexto de rastreio não gravado (tx=${input.transactionId}): ${error instanceof Error ? error.name : 'erro'}`,
    );
  }
}
