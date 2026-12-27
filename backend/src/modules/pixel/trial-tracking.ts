import { paymentTracking } from '../platform-core/payment-tracking';
import type { CheckoutClient } from './checkout-context';
import { checkoutSignals, type Consent } from './checkout-tracking';

const DAY_MS = 24 * 60 * 60_000;
export const TRIAL_TRACKING_RETENTION_DAYS = 90;

/**
 * Visit data frozen on `BillingContract.metadata.trialTracking` when a free trial starts,
 * so the first paid charge (card or PIX) can create its `CheckoutTrackingContext` and emit `Purchase`.
 */
export type TrialTracking = {
  clientIp: string | null;
  clientUserAgent: string | null;
  consent: Consent;
  isTest: boolean;
  contentId: string | null;
  tracking: Record<string, string>;
  recordedAt: string;
};

/** Builds the snapshot to save on the contract at trial start; null for renewals. */
export function buildTrialTracking(input: {
  tracking?: unknown;
  client?: CheckoutClient;
  now: Date;
}): TrialTracking | null {
  const signals = checkoutSignals(input.tracking);
  if (signals.isRenewal) return null;
  const tracking = paymentTracking(input.tracking);
  // Pre-build `fbc` with the visit timestamp so the later `Purchase` keeps the click time.
  if (
    !tracking.fbc &&
    tracking.fbclid &&
    /^[\w-]{8,500}$/.test(tracking.fbclid)
  ) {
    tracking.fbc = `fb.1.${input.now.getTime()}.${tracking.fbclid}`;
  }
  return {
    clientIp: input.client?.ip ?? null,
    clientUserAgent: input.client?.userAgent ?? null,
    consent: signals.consent,
    isTest: signals.isTest,
    contentId: signals.contentId,
    tracking,
    recordedAt: input.now.toISOString(),
  };
}

/** Reads `metadata.trialTracking`, wiping IP/UA once past the 90-day retention window. */
export function readTrialTracking(
  metadata: unknown,
  now = new Date(),
): TrialTracking | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata))
    return null;
  const raw = (metadata as Record<string, unknown>).trialTracking;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const recordedAt =
    typeof row.recordedAt === 'string' ? row.recordedAt : now.toISOString();
  const recordedMs = Date.parse(recordedAt);
  const expired =
    Number.isFinite(recordedMs) &&
    now.getTime() - recordedMs > TRIAL_TRACKING_RETENTION_DAYS * DAY_MS;
  return {
    clientIp:
      !expired && typeof row.clientIp === 'string' ? row.clientIp : null,
    clientUserAgent:
      !expired && typeof row.clientUserAgent === 'string'
        ? row.clientUserAgent
        : null,
    consent:
      row.consent === 'granted' || row.consent === 'rejected'
        ? row.consent
        : null,
    isTest: row.isTest === true,
    contentId: typeof row.contentId === 'string' ? row.contentId : null,
    tracking: paymentTracking(row.tracking),
    recordedAt,
  };
}
