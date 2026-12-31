import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { CartItem, Offer, Prisma } from '@prisma/client';
import { captureAffiliate } from '../affiliate/affiliate-capture';
import type { Snapshot } from '../coproduction/coproduction';
import { captureCoproduction } from '../coproduction/coproduction.service';
import type { ChargeItem } from './offer-fulfillment';
import { generateOfferCode } from './offer-code';
import {
  loadFunnelSales,
  loadSaleItems,
  mainChargeItems,
  type FunnelSale,
  type SaleItem,
} from './offer-sale-items';

type Db = Pick<
  Prisma.TransactionClient,
  | 'cart'
  | 'charge'
  | 'platform'
  | 'offerProduct'
  | 'offerFunnelItem'
  | '$queryRaw'
>;

/** Offer codes never carry a hyphen, so both share the public checkout routes. */
const PREFIX = 'CAR-';
export const MAX_CART_ITEMS = 20;
export const isCartCode = (code: string) => code.startsWith(PREFIX);
export const generateCartCode = () => PREFIX + generateOfferCode(16);

export type CartFunnelSale = FunnelSale & { offer: Offer };
export type CartSale = {
  items: (CartItem & { offer: Offer })[];
  /** What the checkout prices and shows: the cart seen as one offer. Never persisted. */
  sale: Offer;
  products: (SaleItem & { offer: Offer })[];
  /** Union of the items' funnels, one entry per product, without what is already in the cart. */
  funnel: CartFunnelSale[];
};

/** Why an offer cannot be (or stay) in a cart; null when it can. */
export function cartOfferIssue(
  offer: Offer,
  platformTag: string,
  now = new Date(),
): string | null {
  if (offer.platformTag !== platformTag) return 'é de outra plataforma';
  if (offer.renewalMode !== 'NONE') return 'é uma assinatura';
  if (
    !offer.isActive ||
    (offer.expiresAt && offer.expiresAt <= now) ||
    (offer.maxUses !== null && offer.usedCount >= offer.maxUses)
  )
    return 'não está mais disponível';
  return null;
}

/** Methods every item accepts; a cart without any cannot be paid. */
export function commonMethods(offers: readonly Offer[]) {
  return offers[0].acceptedMethods.filter((method) =>
    offers.every((offer) => offer.acceptedMethods.includes(method)),
  );
}

export async function loadCart(
  db: Db,
  code: string,
  now = new Date(),
): Promise<CartSale> {
  const cart = await db.cart.findUnique({
    where: { code },
    include: {
      items: { orderBy: { position: 'asc' }, include: { offer: true } },
    },
  });
  if (!cart?.items.length)
    throw new NotFoundException('Carrinho não encontrado');
  const offers = cart.items.map((item) => item.offer);
  for (const offer of offers) {
    const issue = cartOfferIssue(offer, cart.platformTag, now);
    if (issue) throw new BadRequestException(`"${offer.name}" ${issue}`);
  }
  const acceptedMethods = commonMethods(offers);
  if (!acceptedMethods.length)
    throw new BadRequestException(
      'Os itens do carrinho não têm um meio de pagamento em comum',
    );
  if (await db.charge.count({ where: { cartId: cart.id, status: 'PAID' } }))
    throw new BadRequestException('Este carrinho já foi pago');

  const owners = new Set(offers.map((offer) => offer.ownerUserId));
  const platform = await db.platform.findUnique({
    where: { tag: cart.platformTag },
    select: { ownerUserId: true, isActive: true },
  });
  if (!platform?.isActive) throw new NotFoundException('Plataforma inativa');
  const [sales, funnels] = await Promise.all([
    Promise.all(offers.map((offer) => loadSaleItems(db as never, offer))),
    Promise.all(offers.map((offer) => loadFunnelSales(db as never, offer))),
  ]);
  const products = sales.flatMap((items, i) =>
    items.map((item) => ({ ...item, offer: offers[i] })),
  );
  const seen = new Set(products.map((p) => p.productId));
  const funnel = funnels
    .flatMap((items, i) => items.map((f) => ({ ...f, offer: offers[i] })))
    .filter((f) => !seen.has(f.productId) && seen.add(f.productId));

  const [first] = offers;
  return {
    items: cart.items,
    products,
    funnel,
    sale: {
      ...first,
      id: cart.id,
      code: cart.code,
      // Several sellers: the sale belongs to the platform owner and each seller gets the own line.
      ownerUserId: owners.size === 1 ? first.ownerUserId : platform.ownerUserId,
      name: offers.length === 1 ? first.name : `${offers.length} produtos`,
      description: null,
      amountCents: offers.reduce((n, offer) => n + offer.amountCents, 0),
      acceptedMethods,
      maxInstallments: Math.min(...offers.map((o) => o.maxInstallments)),
      maxUses: null,
      expiresAt: null,
      fulfillment: null,
      metadata: {
        requiresBuyerAddress: offers.some(
          (o) =>
            (o.metadata as Record<string, unknown> | null)
              ?.requiresBuyerAddress === true,
        ),
      },
    },
  };
}

export function cartChargeItems(
  cart: CartSale,
  bumps: readonly CartFunnelSale[],
): ChargeItem[] {
  return [
    ...cart.items.flatMap(({ offer }) =>
      mainChargeItems(
        offer.id,
        cart.products.filter((p) => p.offer.id === offer.id),
        offer.priceOverrideCents,
      ),
    ),
    ...bumps.map((b): ChargeItem => ({
      role: 'BUMP',
      offerId: b.offer.id,
      productId: b.productId,
      title: b.name,
      amountCents: b.amountCents,
    })),
  ];
}

/** One share line per offer: its seller, coproducers and affiliate, over its part of the net. */
export async function captureCart(
  db: Db,
  cart: CartSale,
  items: readonly ChargeItem[],
  buyer: { tracking?: unknown; email: string },
): Promise<Snapshot> {
  const lines = await Promise.all(
    cart.items.map(async ({ offer, affiliateCode }) => {
      const platformTag = offer.platformTag ?? undefined;
      const snapshot = await captureAffiliate(
        db,
        await captureCoproduction(
          db,
          'ofertas',
          offer.id,
          offer.ownerUserId,
          platformTag,
        ),
        {
          product: 'ofertas',
          productId: offer.id,
          ownerUserId: offer.ownerUserId,
          platformTag,
          tracking: withAffiliate(buyer.tracking, affiliateCode),
          buyerEmail: buyer.email,
        },
      );
      return {
        ...(snapshot ?? {
          basis: 'NET' as const,
          version: 0,
          product: 'ofertas' as const,
          productId: offer.id,
          ownerUserId: offer.ownerUserId,
          participants: [],
        }),
        amountCents: items
          .filter((item) => item.offerId === offer.id)
          .reduce((n, item) => n + item.amountCents, 0),
      };
    }),
  );
  return {
    basis: 'NET',
    version: 0,
    product: 'ofertas',
    productId: cart.sale.id,
    ownerUserId: cart.sale.ownerUserId,
    participants: [],
    lines,
  };
}

/** The code the item was added with wins over the one in the checkout address. */
export function withAffiliate(tracking: unknown, code: string | null) {
  return code ? { ...(tracking as object), aff: code } : tracking;
}
