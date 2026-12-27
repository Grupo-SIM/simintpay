import type { PublicBump, PublicOffer } from './offer-checkout-model';

/** `GET /ofertas/public/:code/rastreio`: pixels that won for this visit; never a token. */
export type TrackingSettings = {
  pixels: { pixelId: string }[];
  events: string[];
  consentMode: 'granted-only' | 'unless-rejected';
};

export type EventData = Record<string, unknown>;

/** Reads the response; anything out of the contract means no tracking. */
export function parseTrackingSettings(body: unknown): TrackingSettings | null {
  const data = (body as { data?: Partial<TrackingSettings> } | null)?.data;
  if (!data || !Array.isArray(data.pixels) || !Array.isArray(data.events))
    return null;
  const pixels = data.pixels.filter((p) =>
    /^\d{5,25}$/.test(String(p?.pixelId ?? '')),
  );
  return pixels.length
    ? {
        pixels,
        events: data.events,
        consentMode:
          data.consentMode === 'unless-rejected'
            ? 'unless-rejected'
            : 'granted-only',
      }
    : null;
}

/** Same rule as the server: a refusal never sends, silence only in `unless-rejected`. */
export const consentAllows = (
  mode: TrackingSettings['consentMode'],
  consent: string | undefined,
) => consent === 'granted' || (!consent && mode === 'unless-rejected');

const BUYER_PARAMS = ['name', 'email', 'document', 'phone'];
/**
 * Page address without the buyer data a partner may prefill: the Meta script reports the whole address,
 * and a CPF must never reach it. Null when there is nothing to remove.
 */
export function urlWithoutBuyer(href: string): string | null {
  const url = new URL(href);
  if (!BUYER_PARAMS.some((key) => url.searchParams.has(key))) return null;
  for (const key of BUYER_PARAMS) url.searchParams.delete(key);
  return url.toString();
}

type Item = { id: string; amountCents: number };
const itemsData = (value: number, items: Item[]): EventData => ({
  value,
  currency: 'BRL',
  content_type: 'product',
  content_ids: items.map((i) => i.id),
  contents: items.map((i) => ({
    id: i.id,
    quantity: 1,
    item_price: i.amountCents / 100,
  })),
  num_items: items.length,
});

const mainItem = (offer: PublicOffer, contentId?: string): Item => ({
  id: contentId ?? offer.code,
  amountCents: offer.amountCents,
});

export const checkoutData = (offer: PublicOffer, contentId?: string) =>
  itemsData(offer.amountCents / 100, [mainItem(offer, contentId)]);

export const bumpData = (bump: PublicBump) =>
  itemsData(bump.amountCents / 100, [
    { id: bump.code, amountCents: bump.amountCents },
  ]);

/** An accepted charge, as the events describe it. `transactionId` gives the ids shared with the server. */
export type TrackedOrder = {
  transactionId: string;
  method: string;
  data: EventData;
  /** Pixels definidos pelo servidor para esta venda (evita divergir quando o afiliado não é aceito). */
  pixelIds?: string[];
};

export function mainOrder(
  offer: PublicOffer,
  bumps: PublicBump[],
  charge: {
    transactionId: string;
    method: string;
    amount: number;
    baseAmount?: number;
    pixelIds?: string[];
  },
  contentId?: string,
): TrackedOrder {
  return order(charge, [
    mainItem(offer, contentId),
    ...bumps.map((b) => ({ id: b.code, amountCents: b.amountCents })),
  ]);
}

export function funnelOrder(
  bump: PublicBump,
  stage: 'upsell' | 'downsell',
  charge: {
    transactionId: string;
    method: string;
    amount: number;
    baseAmount?: number;
    pixelIds?: string[];
  },
): TrackedOrder {
  const tracked = order(charge, [
    { id: bump.code, amountCents: bump.amountCents },
  ]);
  return { ...tracked, data: { ...tracked.data, content_category: stage } };
}

function order(
  charge: {
    transactionId: string;
    method: string;
    amount: number;
    baseAmount?: number;
    pixelIds?: string[];
  },
  items: Item[],
): TrackedOrder {
  const rawCents = items.reduce((s, i) => s + i.amountCents, 0);
  // Valor base da venda sem juros e já com cupom (quando informado pelo servidor).
  const targetCents =
    typeof charge.baseAmount === 'number' && charge.baseAmount > 0
      ? Math.round(charge.baseAmount * 100)
      : rawCents;
  const adjusted: Item[] = items.map((i) => ({ ...i }));
  if (rawCents > 0 && targetCents !== rawCents && adjusted.length > 0) {
    let remaining = targetCents;
    for (let i = adjusted.length - 1; i >= 0; i--) {
      const share =
        i === 0
          ? remaining
          : Math.round((adjusted[i].amountCents * targetCents) / rawCents);
      adjusted[i].amountCents = share;
      remaining -= share;
    }
  }
  return {
    transactionId: charge.transactionId,
    method: charge.method,
    ...(charge.pixelIds ? { pixelIds: charge.pixelIds } : {}),
    data: {
      ...itemsData(targetCents / 100, adjusted),
      order_id: charge.transactionId,
      payment_method: charge.method,
    },
  };
}

/** Same ids the server uses for the same facts, so Meta counts each one once. */
export const paymentEventId = (name: string, transactionId: string) =>
  `${name.toLowerCase()}_${transactionId}`;

/** What an accepted charge means right away; `Purchase` waits for a settled payment. */
export function chargeEvents(
  method: string,
  outcome: 'paid' | 'declined' | 'pending',
): string[] {
  const card = method === 'credit_card' || method === 'debit_card';
  return [
    'AddPaymentInfo',
    ...(method === 'pix' ? ['PixGerado'] : []),
    ...(method === 'boleto' ? ['BoletoGerado'] : []),
    ...(card && outcome === 'declined' ? ['CartaoRecusado'] : []),
    ...(outcome === 'paid' ? ['Purchase'] : []),
  ];
}

export const isPaidStatus = (status: unknown) =>
  ['PAID', 'APPROVED', 'COMPLETED'].includes(
    String(status ?? '').toUpperCase(),
  );
