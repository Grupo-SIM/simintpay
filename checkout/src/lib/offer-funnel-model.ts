import type {
  OfferMethod,
  PublicBump,
  PublicOffer,
} from './offer-checkout-model';

/** Etapas do funil pós-compra; `done` = encerrado (ou inexistente). */
export type FunnelStage = 'upsell' | 'downsell' | 'done';

/** Meios em que o funil de um clique funciona (boleto não confirma na hora). */
export const FUNNEL_METHODS: OfferMethod[] = [
  'pix',
  'credit_card',
  'debit_card',
];

/** Item do funil com o papel pedido (`bumps[]` do GET público). */
export const funnelOfferOf = (
  offer: PublicOffer,
  role: 'UPSELL' | 'DOWNSELL',
): PublicBump | null =>
  offer.renewalMode === 'NONE'
    ? ((offer.bumps ?? []).find((bump) => bump.role === role) ?? null)
    : null;

/** Primeira etapa após o pagamento aprovado do pedido principal. */
export function firstFunnelStage(
  offer: PublicOffer,
  method: OfferMethod,
  parentChargeId: string | null,
): FunnelStage {
  if (!parentChargeId || !FUNNEL_METHODS.includes(method)) return 'done';
  return funnelOfferOf(offer, 'UPSELL') ? 'upsell' : 'done';
}

/** Recusar o upsell oferece o downsell (se houver); o resto encerra o funil. */
export function nextFunnelStage(
  offer: PublicOffer,
  stage: FunnelStage,
  accepted: boolean,
): FunnelStage {
  if (stage === 'upsell' && !accepted && funnelOfferOf(offer, 'DOWNSELL'))
    return 'downsell';
  return 'done';
}

/** Valor cobrado do item do funil em reais: sempre o `amountCents` do item, à vista. */
export const funnelAmount = (item: { amountCents: number }) =>
  item.amountCents / 100;

/** Corpo de `POST /ofertas/public/:code/charge` (`:code` = oferta principal) do upsell/downsell. */
export function funnelChargeBody(input: {
  method: OfferMethod;
  parentChargeId: string;
  /** `code` (id do produto) do item UPSELL/DOWNSELL; a URL usa o código da oferta principal. */
  funnelProductId: string;
  customer: { name: string; email: string; document: string; phone: string };
  card?: Record<string, string | undefined>;
}) {
  const { method, customer } = input;
  return {
    paymentMethod: method,
    parentChargeId: input.parentChargeId,
    funnelProductId: input.funnelProductId,
    customerName: customer.name,
    customerEmail: customer.email,
    customerDocument: customer.document,
    customerPhone: customer.phone,
    documentType: customer.document.length === 14 ? 'CNPJ' : 'CPF',
    ...(method === 'pix' ? {} : { installments: 1, card: input.card }),
  };
}
