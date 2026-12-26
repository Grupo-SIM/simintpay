import { BadRequestException } from '@nestjs/common';

/** Events the browser reports itself (page, bump, copy); payment events are born on the server. */
export const BROWSER_EVENTS = [
  'PageView',
  'InitiateCheckout',
  'AddToCart',
  'PixCopiado',
] as const;
export type BrowserEvent = (typeof BROWSER_EVENTS)[number];
export const PAYMENT_EVENTS = [
  'AddPaymentInfo',
  'PixGerado',
  'CartaoRecusado',
  'BoletoGerado',
  'Purchase',
] as const;
export type PaymentEvent = (typeof PAYMENT_EVENTS)[number];
export type CheckoutEvent = BrowserEvent | PaymentEvent;
export const CHECKOUT_EVENTS: readonly CheckoutEvent[] = [
  ...BROWSER_EVENTS,
  ...PAYMENT_EVENTS,
];
/** Off by default: noisy, or already sent by the integrator under another event id. */
const OFF_BY_DEFAULT: readonly CheckoutEvent[] = [
  'InitiateCheckout',
  'PixCopiado',
];

export type ConsentMode = 'granted-only' | 'unless-rejected';
export type Consent = 'granted' | 'rejected' | null;
export type CheckoutTrackingConfig = {
  version: number;
  enabled: boolean;
  events: CheckoutEvent[];
  consentMode: ConsentMode;
};

const isEvent = (value: unknown): value is CheckoutEvent =>
  CHECKOUT_EVENTS.includes(value as CheckoutEvent);

/** Stored `Platform.checkoutTracking`; anything missing or malformed reads as off. */
export function readTrackingConfig(value: unknown): CheckoutTrackingConfig {
  const row = (
    value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  ) as Record<string, unknown>;
  return {
    version: Number.isSafeInteger(row.version) ? (row.version as number) : 0,
    enabled: row.enabled === true,
    events: Array.isArray(row.events)
      ? CHECKOUT_EVENTS.filter((e) => (row.events as unknown[]).includes(e))
      : CHECKOUT_EVENTS.filter((e) => !OFF_BY_DEFAULT.includes(e)),
    consentMode:
      row.consentMode === 'unless-rejected'
        ? 'unless-rejected'
        : 'granted-only',
  };
}

export function validateTrackingConfig(body: unknown): CheckoutTrackingConfig {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Configuração de rastreio inválida');
  const row = body as Record<string, unknown>;
  if (!Number.isSafeInteger(row.version) || (row.version as number) < 0)
    throw new BadRequestException('Versão inválida');
  if (typeof row.enabled !== 'boolean')
    throw new BadRequestException('Informe se o rastreio está ligado');
  if (!Array.isArray(row.events) || !row.events.every(isEvent))
    throw new BadRequestException('Lista de eventos inválida');
  if (
    row.consentMode !== 'granted-only' &&
    row.consentMode !== 'unless-rejected'
  )
    throw new BadRequestException('Modo de consentimento inválido');
  return readTrackingConfig(row);
}

/** `rejected` never sends; without an answer only `unless-rejected` does. */
export const consentAllows = (mode: ConsentMode, consent: Consent) =>
  consent === 'granted' || (consent === null && mode === 'unless-rejected');

/** Signals of the checkout link. Kept apart from the attribution stored in `Transaction.tracking`. */
export function checkoutSignals(tracking: unknown): {
  consent: Consent;
  isTest: boolean;
  contentId: string | null;
} {
  const row = (
    tracking && typeof tracking === 'object' ? tracking : {}
  ) as Record<string, unknown>;
  return {
    consent:
      row.consent === 'granted' || row.consent === 'rejected'
        ? row.consent
        : null,
    isTest: row.test === '1',
    contentId:
      typeof row.cid === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/.test(row.cid)
        ? row.cid
        : null,
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Moment of each attempt, counted from the event: grows to 12 h and stops at 6.5 days (Meta takes up to 7). */
export const RETRY_OFFSETS_MS: readonly number[] = [
  0,
  5 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  4 * HOUR,
  8 * HOUR,
  12 * HOUR,
  ...Array.from({ length: 12 }, (_, i) => (24 + 12 * i) * HOUR),
];

/** Next attempt after `attempts` failures; null when Meta would no longer take the event. */
export function nextAttemptAt(
  eventAt: Date,
  attempts: number,
  now: Date,
): Date | null {
  const offset = RETRY_OFFSETS_MS[attempts];
  if (offset === undefined) return null;
  // An event queued late must not burn its overdue attempts in a row.
  const next = Math.max(eventAt.getTime() + offset, now.getTime() + 5 * MINUTE);
  return next - eventAt.getTime() < 7 * 24 * HOUR ? new Date(next) : null;
}
