import type { Offer, PrismaClient } from '@prisma/client';
import type { ChargeItem, FulfillmentRole } from './offer-fulfillment';

type Db = Pick<PrismaClient, 'offerProduct' | 'offerFunnelItem'>;

/** Produto principal de uma oferta, com o preço do item. */
export type SaleItem = {
  productId: string | null;
  name: string;
  description: string | null;
  amountCents: number;
  originalAmountCents: number | null;
};

/**
 * Produtos principais da oferta, na ordem de exibição. Oferta sem produtos (criada por um caminho
 * legado) vende a si mesma como um único item, ao preço dela.
 */
export async function loadSaleItems(
  db: Db,
  offer: Pick<Offer, 'id' | 'name' | 'description' | 'amountCents'>,
): Promise<SaleItem[]> {
  const rows = await db.offerProduct.findMany({
    where: { offerId: offer.id, product: { isActive: true } },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: { product: true },
  });
  if (rows.length === 0)
    return [
      {
        productId: null,
        name: offer.name,
        description: offer.description,
        amountCents: offer.amountCents,
        originalAmountCents: null,
      },
    ];
  return rows.map((r) => ({
    productId: r.productId,
    name: r.product.name,
    description: r.product.description,
    amountCents: r.amountCents,
    originalAmountCents:
      r.originalAmountCents !== null && r.originalAmountCents > r.amountCents
        ? r.originalAmountCents
        : null,
  }));
}

/** Itens `MAIN` da Charge: um por produto da oferta. */
export const mainChargeItems = (
  offerId: string,
  items: readonly SaleItem[],
  priceOverrideCents?: number | null,
): ChargeItem[] => {
  const list = items.reduce((n, i) => n + i.amountCents, 0);
  const amounts =
    priceOverrideCents != null && items.length && priceOverrideCents !== list
      ? splitCents(
          priceOverrideCents,
          items.map((i) => i.amountCents),
        )
      : items.map((i) => i.amountCents);
  return items.map((i, index) => ({
    role: 'MAIN' as const,
    offerId,
    ...(i.productId ? { productId: i.productId } : {}),
    title: i.name,
    amountCents: amounts[index],
  }));
};

/** Divide um total em centavos proporcionalmente aos pesos; a sobra fica nos primeiros. */
export function splitCents(
  total: number,
  weights: readonly number[],
): number[] {
  const sum = weights.reduce((n, w) => n + w, 0);
  if (sum <= 0) return weights.map(() => 0);
  const parts = weights.map((w) =>
    Number((BigInt(total) * BigInt(w)) / BigInt(sum)),
  );
  let rest = total - parts.reduce((n, p) => n + p, 0);
  for (let i = 0; rest > 0; i = (i + 1) % parts.length) {
    if (weights[i] > 0) {
      parts[i]++;
      rest--;
    }
  }
  return parts;
}

export type FunnelSale = {
  productId: string;
  role: FulfillmentRole;
  name: string;
  description: string | null;
  amountCents: number;
  originalAmountCents: number | null;
  headline: string | null;
  countdownSeconds: number | null;
  hasImage: boolean;
};

/**
 * Itens do funil vendáveis agora: ativos, de produto ativo do mesmo titular da oferta.
 * `role` filtra o tipo; sem ele devolve todos, na ordem configurada.
 */
export async function loadFunnelSales(
  db: Db,
  offer: Pick<Offer, 'id' | 'ownerUserId'>,
  role?: FulfillmentRole,
): Promise<FunnelSale[]> {
  const rows = await db.offerFunnelItem.findMany({
    where: {
      offerId: offer.id,
      isActive: true,
      ...(role ? { role } : {}),
      product: { isActive: true, ownerUserId: offer.ownerUserId },
    },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: { product: true },
  });
  return rows.map((r) => ({
    productId: r.productId,
    role: r.role as FulfillmentRole,
    name: r.product.name,
    description: r.product.description,
    amountCents: r.amountCents,
    originalAmountCents:
      r.originalAmountCents !== null && r.originalAmountCents > r.amountCents
        ? r.originalAmountCents
        : null,
    headline: r.headline,
    countdownSeconds: r.role === 'BUMP' ? null : r.countdownSeconds,
    hasImage: Boolean(r.product.imageUrl),
  }));
}
