import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  funnelItemIssues,
  mirrorOfferFulfillment,
  offerProductIssues,
  sumAmountCents,
  type FunnelItemInput,
  type OfferProductInput,
} from './offer-products';

type Db = Prisma.TransactionClient;

/** Dados de entrega usados quando o produto é criado automaticamente (caminho de produto único). */
export type ProductSeed = {
  description?: string | null;
  files?: unknown[];
  emailBody?: string | null;
  redirectUrl?: string | null;
  imageUrl?: string | null;
};

/**
 * Resolve o produto de cada item: o existente do titular (ativo) ou, sem `productId`, um novo
 * criado com o `name` informado. Devolve os ids na ordem recebida.
 */
export async function resolveProductIds(
  db: Db,
  ownerUserId: string,
  items: readonly {
    productId?: string | null;
    name?: string | null;
    amountCents?: number | null;
  }[],
  seeds: ReadonlyMap<number, ProductSeed> = new Map(),
): Promise<string[]> {
  const wanted = items.flatMap((i) => (i.productId ? [i.productId] : []));
  if (wanted.length) {
    const found = await db.product.findMany({
      where: { id: { in: wanted }, ownerUserId, isActive: true },
      select: { id: true },
    });
    if (found.length !== new Set(wanted).size)
      throw new BadRequestException(
        'Produto não encontrado, inativo ou de outro titular',
      );
  }
  const ids: string[] = [];
  for (const [index, item] of items.entries()) {
    if (item.productId) {
      ids.push(item.productId);
      continue;
    }
    const seed = seeds.get(index);
    const created = await db.product.create({
      data: {
        ownerUserId,
        name: item.name!.trim(),
        amountCents: item.amountCents ?? 0,
        description: seed?.description ?? null,
        files: (seed?.files ?? []) as Prisma.InputJsonValue,
        emailBody: seed?.emailBody ?? null,
        redirectUrl: seed?.redirectUrl ?? null,
        imageUrl: seed?.imageUrl ?? null,
      },
      select: { id: true },
    });
    ids.push(created.id);
  }
  return ids;
}

type PriceOptional<T extends { amountCents: number }> = Omit<
  T,
  'amountCents'
> & { amountCents?: number | null };

/** Itens como chegam da API: o preço pode faltar e então vale o padrão do produto. */
export type OfferItemsDraft = {
  products: PriceOptional<OfferProductInput>[];
  funnel?: PriceOptional<FunnelItemInput>[];
  seeds?: ReadonlyMap<number, ProductSeed>;
  /** Oferta sem produtos (cobrança avulsa): o preço da oferta, em centavos. */
  standaloneAmountCents?: number;
};

/**
 * Completa o preço dos itens sem `amountCents` com o preço padrão do produto do titular (uma
 * consulta para todos). Sem padrão (0) o preço fica 0 e a validação recusa o item.
 */
export async function withDefaultPrices(
  db: Pick<Db, 'product'>,
  ownerUserId: string,
  draft: OfferItemsDraft,
): Promise<OfferItems> {
  const ids = [...draft.products, ...(draft.funnel ?? [])].flatMap((i) =>
    i.amountCents == null && i.productId ? [i.productId] : [],
  );
  const prices = new Map<string, number>();
  if (ids.length) {
    const rows = await db.product.findMany({
      where: { id: { in: ids }, ownerUserId },
      select: { id: true, amountCents: true },
    });
    for (const row of rows) prices.set(row.id, row.amountCents);
  }
  const priced = <T extends { productId?: string | null }>(
    item: T & { amountCents?: number | null },
  ) => ({
    ...item,
    amountCents:
      item.amountCents ??
      (item.productId ? (prices.get(item.productId) ?? 0) : 0),
  });
  return {
    ...draft,
    products: draft.products.map(priced),
    funnel: draft.funnel?.map(priced),
  };
}

export type OfferItems = {
  products: OfferProductInput[];
  /** Só com `products` vazio: o preço da oferta sem produtos. */
  standaloneAmountCents?: number;
  /** `undefined` mantém o funil atual; lista (mesmo vazia) substitui. */
  funnel?: FunnelItemInput[];
  seeds?: ReadonlyMap<number, ProductSeed>;
};

/** Valida sem tocar no banco; lança 400 com todos os problemas. */
export function assertOfferItems(items: OfferItems) {
  const issues = [
    ...offerProductIssues(items.products, items.standaloneAmountCents),
    ...funnelItemIssues(
      items.funnel ?? [],
      items.products.flatMap((p) => (p.productId ? [p.productId] : [])),
    ),
  ];
  if (issues.length) throw new BadRequestException(issues.join('. '));
}

/**
 * Substitui os produtos (e, quando informado, o funil) da oferta e devolve o novo preço (soma).
 * A oferta é recalculada pelo chamador; o espelho `Offer.fulfillment` é atualizado aqui.
 */
export async function writeOfferItems(
  db: Db,
  offer: { id: string; ownerUserId: string },
  items: OfferItems,
): Promise<number> {
  assertOfferItems(items);
  const mainIds = await resolveProductIds(
    db,
    offer.ownerUserId,
    items.products,
    items.seeds,
  );
  await db.offerProduct.deleteMany({ where: { offerId: offer.id } });
  await db.offerProduct.createMany({
    data: items.products.map((p, position) => ({
      offerId: offer.id,
      productId: mainIds[position],
      amountCents: p.amountCents,
      originalAmountCents: p.originalAmountCents ?? null,
      position,
    })),
  });
  if (items.funnel) {
    const funnelIds = await resolveProductIds(
      db,
      offer.ownerUserId,
      items.funnel,
    );
    if (funnelIds.some((id) => mainIds.includes(id)))
      throw new BadRequestException(
        'Um produto da oferta não pode ser vendido também no funil',
      );
    await db.offerFunnelItem.deleteMany({ where: { offerId: offer.id } });
    await db.offerFunnelItem.createMany({
      data: items.funnel.map((f, position) => ({
        offerId: offer.id,
        productId: funnelIds[position],
        role: f.role,
        amountCents: f.amountCents,
        originalAmountCents: f.originalAmountCents ?? null,
        headline: f.headline?.trim() || null,
        countdownSeconds:
          f.role === 'BUMP' ? null : (f.countdownSeconds ?? null),
        isActive: f.isActive !== false,
        position,
      })),
    });
  }
  const total = items.products.length
    ? sumAmountCents(items.products)
    : (items.standaloneAmountCents ?? 0);
  await db.offer.update({
    where: { id: offer.id },
    data: { amountCents: total },
  });
  await mirrorOfferFulfillment(db, offer.id);
  return total;
}
