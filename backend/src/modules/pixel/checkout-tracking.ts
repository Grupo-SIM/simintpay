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
export const TRIAL_EVENTS = ['StartTrial'] as const;
export type TrialEvent = (typeof TRIAL_EVENTS)[number];
export type CheckoutEvent = BrowserEvent | PaymentEvent | TrialEvent;
export const CHECKOUT_EVENTS: readonly CheckoutEvent[] = [
  ...BROWSER_EVENTS,
  ...PAYMENT_EVENTS,
  ...TRIAL_EVENTS,
];
export type ConsentMode = 'granted-only' | 'unless-rejected';
export type Consent = 'granted' | 'rejected' | null;
export type CheckoutTrackingConfig = {
  version: number;
  events: CheckoutEvent[];
  consentMode: ConsentMode;
};

const isEvent = (value: unknown): value is CheckoutEvent =>
  CHECKOUT_EVENTS.includes(value as CheckoutEvent);

/** Stored `Platform.checkoutTracking`; anything missing or malformed reads as the default (every event). */
export function readTrackingConfig(value: unknown): CheckoutTrackingConfig {
  const row = (
    value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  ) as Record<string, unknown>;
  let events: CheckoutEvent[];
  if (Array.isArray(row.events)) {
    events = CHECKOUT_EVENTS.filter((e) =>
      (row.events as unknown[]).includes(e),
    );
    // Plataformas que salvaram antes de `StartTrial` existir passam a recebê-lo automaticamente.
    if (row.schemaVersion !== 2 && !events.includes('StartTrial'))
      events.push('StartTrial');
  } else {
    events = [...CHECKOUT_EVENTS];
  }
  return {
    version: Number.isSafeInteger(row.version) ? (row.version as number) : 0,
    events,
    consentMode:
      row.consentMode === 'granted-only' ? 'granted-only' : 'unless-rejected',
  };
}

export function validateTrackingConfig(body: unknown): CheckoutTrackingConfig {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Configuração de rastreio inválida');
  const row = body as Record<string, unknown>;
  if (!Number.isSafeInteger(row.version) || (row.version as number) < 0)
    throw new BadRequestException('Versão inválida');
  if (!Array.isArray(row.events) || !row.events.every(isEvent))
    throw new BadRequestException('Lista de eventos inválida');
  if (
    row.consentMode !== 'granted-only' &&
    row.consentMode !== 'unless-rejected'
  )
    throw new BadRequestException('Modo de consentimento inválido');
  return readTrackingConfig({ ...row, schemaVersion: 2 });
}

/** `rejected` never sends; without an answer only `unless-rejected` does. */
export const consentAllows = (mode: ConsentMode, consent: Consent) =>
  consent === 'granted' || (consent === null && mode === 'unless-rejected');

/** Signals of the checkout link. Kept apart from the attribution stored in `Transaction.tracking`. */
export function checkoutSignals(tracking: unknown): {
  consent: Consent;
  isTest: boolean;
  contentId: string | null;
  /** The buyer is already a customer of the integrator: nothing here is a new sale. */
  isRenewal: boolean;
  /** The integrator already reported `InitiateCheckout` for this visit. */
  checkoutReported: boolean;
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
    isRenewal: row.renewal === '1',
    checkoutReported: row.ic === '1',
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
