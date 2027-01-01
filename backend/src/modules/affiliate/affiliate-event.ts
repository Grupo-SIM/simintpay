import type { Prisma } from '@prisma/client';
import {
  affiliateAmount,
  affiliateShares,
  snapshotFrom,
} from '../coproduction/coproduction';

type Sale = {
  financialSnapshot: Prisma.JsonValue | null;
  netAmount: Prisma.Decimal | null;
};
/** Account id → id the platform gave that merchant. */
export type MerchantIds = ReadonlyMap<string, string>;

const merchantField = (merchants: MerchantIds, userId: string) => {
  const merchantId = merchants.get(userId);
  return merchantId ? { merchantId } : {};
};

/** Accounts of the affiliates in these sales. */
export function saleAffiliateUserIds(sales: readonly Sale[]): string[] {
  return [
    ...new Set(
      sales.flatMap((sale) => {
        try {
          const snapshot = snapshotFrom(sale.financialSnapshot);
          return (snapshot?.lines ?? [snapshot]).flatMap((line) =>
            line?.affiliate ? [line.affiliate.userId] : [],
          );
        } catch {
          return [];
        }
      }),
    ),
  ];
}

/**
 * Affiliate block of the sales API events: public code, commission of this very sale and the
 * display name. `merchantId` is the platform's own id of that person, only when the platform
 * registered them as a merchant. Never an e-mail, an internal id or anyone else's amounts.
 * Absent without commission.
 */
export function saleAffiliateEvent(
  sale: Sale,
  merchants: MerchantIds = new Map(),
):
  | {
      code: string;
      commissionCents: number;
      name?: string;
      merchantId?: string;
    }
  | undefined {
  if (sale.netAmount === null) return undefined;
  try {
    const snapshot = snapshotFrom(sale.financialSnapshot);
    const affiliate = snapshot?.affiliate;
    if (!snapshot || !affiliate) return undefined;
    const cents = affiliateAmount(snapshot, sale.netAmount).mul(100).toNumber();
    return {
      code: affiliate.code,
      commissionCents: cents,
      ...(affiliate.name ? { name: affiliate.name } : {}),
      ...merchantField(merchants, affiliate.userId),
    };
  } catch {
    return undefined;
  }
}

/** The same block for each item of a cart, which may come from different affiliates. */
export function cartAffiliateEvents(
  sale: Sale,
  merchants: MerchantIds = new Map(),
) {
  const snapshot = snapshotFrom(sale.financialSnapshot);
  if (!snapshot || sale.netAmount === null) return [];
  return affiliateShares(snapshot, sale.netAmount).map((share) => ({
    offerId: share.productId,
    code: share.code,
    commissionCents: share.amount.mul(100).toNumber(),
    ...(share.name ? { name: share.name } : {}),
    ...merchantField(merchants, share.userId),
  }));
}
