type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  loaded: boolean;
  version: string;
  disablePushState: boolean;
};
type PixelWindow = Window & { fbq?: Fbq; _fbq?: Fbq };

/**
 * Loads Meta's script and starts each pixel. Automatic events are off: they would report clicked texts
 * and form fields; only the events of this checkout go out.
 */
export function startPixels(pixelIds: string[], externalId?: string) {
  const w = window as PixelWindow;
  if (!w.fbq) {
    const fbq = ((...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    }) as Fbq;
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.disablePushState = true;
    w.fbq = fbq;
    w._fbq = fbq;
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
  }
  const initData = externalId ? { external_id: externalId } : undefined;
  for (const id of pixelIds) {
    w.fbq('set', 'autoConfig', false, id);
    if (initData) w.fbq('init', id, initData);
    else w.fbq('init', id);
  }
}

const STANDARD = [
  'PageView',
  'InitiateCheckout',
  'AddToCart',
  'AddPaymentInfo',
  'StartTrial',
  'Purchase',
];

export function firePixels(
  pixelIds: string[],
  name: string,
  eventId: string,
  data?: Record<string, unknown>,
) {
  const method = STANDARD.includes(name) ? 'trackSingle' : 'trackSingleCustom';
  for (const id of pixelIds)
    (window as PixelWindow).fbq?.(method, id, name, data ?? {}, {
      eventID: eventId,
    });
}
