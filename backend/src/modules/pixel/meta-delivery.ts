import type { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { PAYMENT_EVENTS } from './checkout-tracking';

/** One payment event this checkout already sends to Meta: the level that won and its pixels. */
export type MetaDelivery = {
  event: string;
  level: 'affiliate' | 'offer' | 'platform';
  pixelIds: string[];
};

/**
 * What the checkout itself sends to Meta, by sale, read from the queue. Goes in the sales webhook so the
 * integrator does not send the same events again. Events held back (test, no consent) are not listed.
 */
export async function metaDeliveries(
  db: Pick<PrismaService, 'pixelEventOutbox'>,
  transactionIds: string[],
): Promise<Map<string, MetaDelivery[]>> {
  const result = new Map<string, MetaDelivery[]>();
  if (!transactionIds.length) return result;
  const rows = await db.pixelEventOutbox.findMany({
    where: {
      transactionId: { in: transactionIds },
      eventName: { in: [...PAYMENT_EVENTS] },
      status: { notIn: ['test', 'no_consent'] },
    },
    select: {
      transactionId: true,
      eventName: true,
      level: true,
      pixelId: true,
    },
    orderBy: { id: 'asc' },
  });
  for (const row of rows) {
    const list = result.get(row.transactionId!) ?? [];
    result.set(row.transactionId!, list);
    let entry = list.find((e) => e.event === row.eventName);
    if (!entry) {
      entry = { event: row.eventName, level: 'platform', pixelIds: [] };
      list.push(entry);
    }
    // A coproducer rides along with the owner level and never defines it.
    if (row.level === 'affiliate' || row.level === 'offer')
      entry.level = row.level;
    entry.pixelIds.push(row.pixelId);
  }
  return result;
}
