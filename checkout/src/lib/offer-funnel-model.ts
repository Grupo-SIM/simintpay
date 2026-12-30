import type {
  OfferMethod,
  PublicBump,
  PublicOffer,
} from './offer-checkout-model';

/** Uma tela do funil pós-compra. */
export type FunnelStep = {
  stage: 'upsell' | 'downsell';
  bump: PublicBump;
  /** Oferta que cobra o item; ausente fora do carrinho (é a própria oferta do checkout). */
  offerCode?: string;
};

/** Meios em que o funil de um clique funciona (boleto não confirma na hora). */
export const FUNNEL_METHODS: OfferMethod[] = [
  'pix',
  'credit_card',
  'debit_card',
];

/** Pares upsell/downsell na ordem de exibição: um por oferta (o carrinho tem várias). */
function funnelPairs(offer: PublicOffer) {
  if (offer.renewalMode !== 'NONE') return [];
  const bumps = offer.bumps ?? [];
  return bumps
    .filter((bump) => bump.role === 'UPSELL')
    .filter(
      (bump, i, all) =>
        all.findIndex((b) => b.offerCode === bump.offerCode) === i,
    )
    .map((upsell) => ({
      upsell,
      downsell: bumps.find(
        (b) => b.role === 'DOWNSELL' && b.offerCode === upsell.offerCode,
      ),
    }));
}

const stepOf = (
  stage: FunnelStep['stage'],
  bump: PublicBump | undefined,
): FunnelStep | null =>
  bump ? { stage, bump, offerCode: bump.offerCode } : null;

/** Primeira tela após o pagamento aprovado do pedido principal; null encerra. */
export function firstFunnelStep(
  offer: PublicOffer,
  method: OfferMethod,
  parentChargeId: string | null,
): FunnelStep | null {
  if (!parentChargeId || !FUNNEL_METHODS.includes(method)) return null;
  return stepOf('upsell', funnelPairs(offer)[0]?.upsell);
}

/** Recusar o upsell oferece o downsell dele; o resto passa ao upsell da próxima oferta. */
export function nextFunnelStep(
  offer: PublicOffer,
  step: FunnelStep,
  accepted: boolean,
): FunnelStep | null {
  const pairs = funnelPairs(offer);
  const index = pairs.findIndex((p) => p.upsell.offerCode === step.offerCode);
  return (
    (step.stage === 'upsell' && !accepted
      ? stepOf('downsell', pairs[index]?.downsell)
      : null) ?? stepOf('upsell', pairs[index + 1]?.upsell)
  );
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
