import { frequencyLabel, planTypeOf } from './legacy-links.compat';

type Money = { toString(): string } | number;

/**
 * Body of the legacy `subscription_activated` webhook for an offer: same fields as
 * `checkout-subscription-link-card` (amounts in reais, `linkId` = the offer id, `planName` = the
 * offer name), plus the outbox ids. The buyer document is left out, like every platform outbox
 * payload.
 */
export function subscriptionActivatedPayload(input: {
  offer: {
    id: string;
    name: string;
    intervalType: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' | null;
    intervalCount: number | null;
  };
  charge: {
    id: string;
    contractId: string | null;
    customerEmail: string | null;
    customerName: string | null;
  };
  tx: {
    id: string;
    amount: Money;
    netAmount: Money | null;
    paymentMethod: unknown;
    customerPhone?: string | null;
  };
}): Record<string, unknown> {
  const { offer, charge, tx } = input;
  const amount = Number(tx.amount);
  const net = Number(Number(tx.netAmount ?? tx.amount).toFixed(2));
  return {
    customerEmail: charge.customerEmail,
    customerName: charge.customerName,
    planName: offer.name,
    paymentMethod: String(tx.paymentMethod),
    frequencyType: planTypeOf(frequencyLabel(offer)),
    amountCharged: amount,
    netAmount: net,
    amountCents: Math.round(amount * 100),
    netAmountCents: Math.round(net * 100),
    orderId: tx.id,
    offerId: offer.id,
    chargeId: charge.id,
    contractId: charge.contractId,
    linkId: offer.id,
    phone: tx.customerPhone ?? undefined,
  };
}

/**
 * Payload of `subscription_expired` on the signed outbox: the contract ended (cancelled and past
 * `accessEndsAt`, suspended or finished). `orderId` is the contract id (stable, the consumer
 * revokes the buyer's grants of the offer); amounts are zero; `paymentMethod` is the one of the
 * last paid cycle. The cycle goes in `chargeId` (the outbox `eventKey` is `contract:chargeId`).
 */
export function subscriptionExpiredPayload(input: {
  offer: {
    id: string;
    name: string;
    intervalType: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' | null;
    intervalCount: number | null;
  };
  contract: {
    id: string;
    customerEmail: string | null;
    customerName: string | null;
  };
  lastChargeId: string;
  paymentMethod: unknown;
}): Record<string, unknown> {
  const { offer, contract } = input;
  return {
    customerEmail: contract.customerEmail,
    customerName: contract.customerName,
    planName: offer.name,
    paymentMethod: String(input.paymentMethod ?? 'CREDIT_CARD'),
    frequencyType: planTypeOf(frequencyLabel(offer)),
    amountCharged: 0,
    netAmount: 0,
    amountCents: 0,
    netAmountCents: 0,
    orderId: contract.id,
    offerId: offer.id,
    chargeId: input.lastChargeId,
    contractId: contract.id,
    linkId: offer.id,
  };
}
