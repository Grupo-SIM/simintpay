import { useCallback, useEffect, useRef } from 'react';
import { SIM_API_URL } from '@/lib/api-config';
import {
  bumpData,
  chargeEvents,
  checkoutData,
  consentAllows,
  parseTrackingSettings,
  paymentEventId,
  urlWithoutBuyer,
  type EventData,
  type TrackedOrder,
} from '@/lib/checkout-events';
import { firePixels, startPixels } from '@/lib/meta-pixel';
import type { PublicBump, PublicOffer } from '@/lib/offer-checkout-model';
import { browserCheckoutTracking } from '@/lib/payment-tracking';

type Active = {
  pixelIds: string[];
  events: string[];
  tracking: Record<string, string>;
};

/** UUID v4; `crypto.randomUUID` is missing in older webviews. */
const uuid = () =>
  crypto.randomUUID?.() ??
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (
      Number(c) ^
      (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))
    ).toString(16),
  );

export type CheckoutTracking = {
  bumpAdded: (bump: PublicBump) => void;
  pixCopied: (order: TrackedOrder) => void;
  trialStarted: (contractId: string, pixelIds?: string[]) => void;
  charged: (
    order: TrackedOrder,
    outcome: 'paid' | 'declined' | 'pending',
  ) => void;
  paid: (order: TrackedOrder) => void;
};

/**
 * Meta events of the checkout page. Without a pixel, or after a refusal, nothing is loaded.
 * Every failure is silent: tracking never gets in the way of a payment. The server reports the payment
 * events by itself with the same ids; page events are sent to it from here.
 */
export function useCheckoutTracking(
  code: string | null,
  offer: PublicOffer | null,
  preview: boolean,
): CheckoutTracking {
  const active = useRef<Promise<Active | null> | null>(null);

  /** Browser pixel and, for page events, its server pair. */
  const send = useCallback(
    (
      name: string,
      eventId: string,
      data?: EventData,
      server?: Record<string, string>,
      pixelIds?: string[],
    ) => {
      void active.current
        ?.then((on) => {
          if (!on || !on.events.includes(name)) return;
          const targets = pixelIds
            ? on.pixelIds.filter((id) => pixelIds.includes(id))
            : on.pixelIds;
          if (!on.tracking.test && targets.length)
            firePixels(targets, name, eventId, data);
          if (!server) return;
          return fetch(
            `${SIM_API_URL}/ofertas/public/${encodeURIComponent(code!)}/rastreio/eventos`,
            {
              method: 'POST',
              keepalive: true,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name,
                eventId,
                // Read again: the Meta script may have created its cookies by now.
                tracking: { ...browserCheckoutTracking(), ...on.tracking },
                ...server,
              }),
            },
          );
        })
        .catch(() => undefined);
    },
    [code],
  );

  useEffect(() => {
    if (preview || !offer || !code || active.current) return;
    active.current = (async () => {
      const tracking = browserCheckoutTracking();
      if (tracking.consent === 'rejected' || tracking.renewal) return null;
      const aff = tracking.aff
        ? `?aff=${encodeURIComponent(tracking.aff)}`
        : '';
      const response = await fetch(
        `${SIM_API_URL}/ofertas/public/${encodeURIComponent(code)}/rastreio${aff}`,
      );
      if (!response.ok) return null;
      const settings = parseTrackingSettings(await response.json());
      if (!settings || !consentAllows(settings.consentMode, tracking.consent))
        return null;
      const pixelIds = settings.pixels.map((p) => p.pixelId);
      if (!tracking.test) {
        const clean = urlWithoutBuyer(window.location.href);
        if (clean) window.history.replaceState(window.history.state, '', clean);
        startPixels(pixelIds, tracking.vid);
      }
      return {
        pixelIds,
        events: settings.events.filter(
          (e) => !(tracking.ic && e === 'InitiateCheckout'),
        ),
        tracking,
      };
    })().catch(() => null);
    const page = uuid();
    send('PageView', page, undefined, {});
    send(
      'InitiateCheckout',
      page,
      checkoutData(offer, browserCheckoutTracking().cid),
      {},
    );
  }, [preview, offer, code, send]);

  const bumpAdded = useCallback(
    (bump: PublicBump) =>
      send('AddToCart', uuid(), bumpData(bump), { bump: bump.code }),
    [send],
  );
  const pixCopied = useCallback(
    (order: TrackedOrder) =>
      send('PixCopiado', uuid(), order.data, {
        transactionId: order.transactionId,
      }),
    [send],
  );
  const trialStarted = useCallback(
    (contractId: string, pixelIds?: string[]) =>
      send(
        'StartTrial',
        `starttrial_${contractId}`,
        { value: 0, currency: 'BRL' },
        undefined,
        pixelIds,
      ),
    [send],
  );
  const charged = useCallback(
    (order: TrackedOrder, outcome: 'paid' | 'declined' | 'pending') => {
      for (const name of chargeEvents(order.method, outcome))
        send(
          name,
          paymentEventId(name, order.transactionId),
          order.data,
          undefined,
          order.pixelIds,
        );
    },
    [send],
  );
  const paid = useCallback(
    (order: TrackedOrder) =>
      send(
        'Purchase',
        paymentEventId('Purchase', order.transactionId),
        order.data,
        undefined,
        order.pixelIds,
      ),
    [send],
  );
  return { bumpAdded, pixCopied, trialStarted, charged, paid };
}
