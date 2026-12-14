import type { PublicOffer } from './offer-checkout-model';

const REQUIRED_KEYS = [
  'code',
  'name',
  'description',
  'amountCents',
  'acceptedMethods',
  'maxInstallments',
  'renewalMode',
  'intervalType',
  'intervalCount',
  'trialDays',
  'pricing',
  'bumps',
];
const OPTIONAL_KEYS = ['products', 'originalAmountCents'];

/** Id do produto do bump: aceita `code`, `productId` ou o formato antigo `offerId`. */
function normalizeBump(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const { productId, offerId, ...rest } = value as Record<string, unknown>;
  return { ...rest, code: rest.code ?? productId ?? offerId };
}

const optionalCents = (v: unknown) =>
  v === undefined ||
  v === null ||
  (Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 1e11);

function validProducts(value: unknown) {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= 50 &&
      value.every(
        (p) =>
          p &&
          typeof p === 'object' &&
          typeof p.name === 'string' &&
          p.name.length <= 500 &&
          (p.description == null ||
            (typeof p.description === 'string' &&
              p.description.length <= 10000)) &&
          Number.isSafeInteger(p.amountCents) &&
          p.amountCents >= 0 &&
          p.amountCents <= 1e11 &&
          optionalCents(p.originalAmountCents),
      ))
  );
}

/**
 * Valida e normaliza o rascunho da prévia (campos públicos de exibição, nunca credenciais).
 * Tolerante: `products`/`originalAmountCents` são opcionais e os bumps aceitam `productId` ou
 * o formato antigo `offerId` no lugar de `code`. Devolve null quando inválido.
 */
export function parseOfferPreviewDraft(value: unknown): PublicOffer | null {
  if (!value || typeof value !== 'object') return null;
  const message = value as Record<string, unknown>;
  if (
    message.type !== 'payment-link-preview:draft' ||
    message.version !== 1 ||
    !message.draft ||
    typeof message.draft !== 'object'
  )
    return null;
  const raw = message.draft as Record<string, unknown>;
  const d: Record<string, unknown> = {
    ...raw,
    bumps: Array.isArray(raw.bumps) ? raw.bumps.map(normalizeBump) : raw.bumps,
  };
  const keys = Object.keys(d);
  const ok =
    validPricing(d.pricing, Number(d.maxInstallments)) &&
    validBumps(d.bumps) &&
    validProducts(d.products) &&
    optionalCents(d.originalAmountCents) &&
    keys.every((k) => REQUIRED_KEYS.includes(k) || OPTIONAL_KEYS.includes(k)) &&
    REQUIRED_KEYS.every((key) => Object.hasOwn(d, key)) &&
    d.code === 'preview' &&
    typeof d.name === 'string' &&
    d.name.length <= 500 &&
    typeof d.description === 'string' &&
    d.description.length <= 10000 &&
    Number.isSafeInteger(d.amountCents) &&
    Number(d.amountCents) >= 0 &&
    Number(d.amountCents) <= 1e11 &&
    Array.isArray(d.acceptedMethods) &&
    d.acceptedMethods.length <= 4 &&
    d.acceptedMethods.every((m) =>
      ['PIX', 'CREDIT_CARD', 'DEBIT_CARD', 'BOLETO'].includes(m),
    ) &&
    Number.isInteger(d.maxInstallments) &&
    Number(d.maxInstallments) >= 1 &&
    Number(d.maxInstallments) <= 12 &&
    ['NONE', 'AUTO_CHARGE', 'MANUAL_PAY'].includes(String(d.renewalMode)) &&
    ['DAY', 'WEEK', 'MONTH', 'YEAR'].includes(String(d.intervalType)) &&
    Number.isSafeInteger(d.intervalCount) &&
    Number(d.intervalCount) >= 1 &&
    Number.isSafeInteger(d.trialDays) &&
    Number(d.trialDays) >= 0;
  return ok ? (d as unknown as PublicOffer) : null;
}

export function validPricing(value: unknown, max: number) {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  const money = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12;
  return (
    money(p.pixAmount) &&
    money(p.debitAmount) &&
    Array.isArray(p.options) &&
    p.options.length <= max &&
    p.options.every(
      (o, i) =>
        o &&
        typeof o === 'object' &&
        o.installments === i + 1 &&
        money(o.totalAmount) &&
        money(o.installmentAmount) &&
        money(o.interestAmount) &&
        Math.abs(o.installmentAmount * o.installments - o.totalAmount) <=
          o.installments * 0.011,
    )
  );
}

function validBumps(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length <= 6 &&
    value.every(
      (b) =>
        b &&
        typeof b === 'object' &&
        typeof b.code === 'string' &&
        b.code.length > 0 &&
        b.role === 'BUMP' &&
        typeof b.name === 'string' &&
        b.name.length <= 500 &&
        (b.description === null ||
          (typeof b.description === 'string' &&
            b.description.length <= 10000)) &&
        Number.isSafeInteger(b.amountCents) &&
        b.amountCents >= 0 &&
        optionalCents(b.originalAmountCents),
    )
  );
}
