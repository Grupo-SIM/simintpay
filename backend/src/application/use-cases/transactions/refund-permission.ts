import type { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/** Admin, or the sale's owner (seller / current owner of its platform). Co-producers and affiliates never refund. */
export async function canRefundTransaction(
  prisma: PrismaService,
  actor: { userId: string; role: string },
  tx: { userId: string; platformTag: string | null },
): Promise<boolean> {
  if (actor.role === 'ADMIN') return true;
  if (!actor.userId) return false;
  if (tx.userId === actor.userId) return true;
  if (!tx.platformTag) return false;
  const platform = await prisma.platform.findUnique({
    where: { tag: tx.platformTag },
    select: { ownerUserId: true },
  });
  return platform?.ownerUserId === actor.userId;
}
