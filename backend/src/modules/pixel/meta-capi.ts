import { createHash, randomUUID } from 'node:crypto';

/** Same version the integrator uses (checked 2026-12-19). */
const GRAPH_URL = 'https://graph.facebook.com/v27.0';

const sha256 = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');
const hashed = (value: string | null) => (value ? [sha256(value)] : undefined);

/** Normalization required by Meta (Customer Information Parameters) before hashing. */
export function normEmail(raw?: string | null): string | null {
  const v = raw?.trim().toLowerCase();
  return v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
}
export function normPhone(raw?: string | null): string | null {
  if (!raw) return null;
  const international = /^\s*(\+|00)/.test(raw);
  let digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!international && (digits.length === 10 || digits.length === 11))
    digits = `55${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}
const normName = (raw?: string) =>
  raw?.toLowerCase().replace(/[^\p{L}]/gu, '') || null;

export type CapiPerson = {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** Attribution of the link: `vid` (visitor id for Meta `external_id`), `fbc`, `fbp`, `fbclid`. */
  tracking: Record<string, string>;
};

/** Contact goes only as SHA-256; `fbc`, `fbp`, IP and user agent go as they are (Meta's rule). */
export function buildUserData(p: CapiPerson, eventAt: Date) {
  const names = p.name?.trim().split(/\s+/).filter(Boolean) ?? [];
  const { fbclid, vid, fbp } = p.tracking;
  const fbc =
    p.tracking.fbc ??
    (fbclid && /^[\w-]{8,500}$/.test(fbclid)
      ? `fb.1.${eventAt.getTime()}.${fbclid}`
      : undefined);
  return {
    client_ip_address: p.ip ?? undefined,
    client_user_agent: p.userAgent ?? undefined,
    em: hashed(normEmail(p.email)),
    ph: hashed(normPhone(p.phone)),
    fn: hashed(normName(names[0])),
    ln: hashed(names.length > 1 ? normName(names.at(-1)) : null),
    external_id: hashed(vid ?? null),
    fbc,
    fbp,
  };
}

export type CapiEvent = {
  event_name: string;
  event_id: string;
  event_time: number;
  action_source: 'website' | 'system_generated';
  event_source_url?: string;
  user_data: ReturnType<typeof buildUserData>;
  custom_data?: Record<string, unknown>;
};

export type CapiResult = { ok: true } | { ok: false; error: string };

/**
 * Synthetic PageView payload for the "Enviar evento de teste" button.
 * Includes a hashed `external_id` (Meta rejects `user_data` with only `client_user_agent`
 * as HTTP 400 code 100/2804050) and `event_source_url` required for `action_source: 'website'`.
 */
export function buildTestEvent(now = new Date(), baseUrl?: string): CapiEvent {
  const eventId = `test_${randomUUID()}`;
  const trimmedBase = baseUrl?.trim().replace(/\/+$/, '');
  return {
    event_name: 'PageView',
    event_id: eventId,
    event_time: Math.floor(now.getTime() / 1000),
    action_source: 'website',
    event_source_url: trimmedBase
      ? `${trimmedBase}/`
      : 'https://simintpay.com/',
    user_data: buildUserData(
      {
        userAgent: 'SimIntPay/TestEvent',
        tracking: { vid: eventId },
      },
      now,
    ),
  };
}

/**
 * One event to one pixel. The token travels in the body and never leaves this function: Meta echoes a
 * malformed token in its message, so only the error codes are kept.
 */
export async function sendCapiEvent(
  pixelId: string,
  token: string,
  event: unknown,
  retryAfterMs = 1500,
  testEventCode?: string,
): Promise<CapiResult> {
  const post = async (): Promise<CapiResult & { network?: boolean }> => {
    try {
      const response = await fetch(`${GRAPH_URL}/${pixelId}/events`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          data: [event],
          access_token: token,
          ...(testEventCode ? { test_event_code: testEventCode } : {}),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        events_received?: number;
        error?: { code?: number; error_subcode?: number };
      };
      if (response.ok && !body.error && body.events_received === 1)
        return { ok: true };
      const codes = [body.error?.code, body.error?.error_subcode]
        .filter((c) => typeof c === 'number')
        .join('/');
      return {
        ok: false,
        error: `Meta HTTP ${response.status}${codes ? ` (código ${codes})` : ''}`,
      };
    } catch (error) {
      const timeout = error instanceof Error && error.name === 'TimeoutError';
      return {
        ok: false,
        network: !timeout,
        error: timeout
          ? 'Tempo esgotado ao falar com a Meta'
          : 'Falha de rede ao falar com a Meta',
      };
    }
  };
  const first = await post();
  if (first.ok || !first.network) return first;
  // Same event id: Meta deduplicates if the first one did arrive.
  await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
  return post();
}
