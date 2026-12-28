import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  readTrackingConfig,
  validateTrackingConfig,
} from './checkout-tracking';
import { buildTestEvent, buildUserData, sendCapiEvent } from './meta-capi';
import { buildTrialTracking, readTrialTracking } from './trial-tracking';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

test('Item 3: external_id uses vid only, never src', () => {
  const onlySrc = buildUserData(
    { tracking: { src: 'anuncio01', fbp: 'fb.1.1.2' } },
    new Date('2026-12-27T12:00:00Z'),
  );
  expect(onlySrc.external_id).toBeUndefined();

  const withVid = buildUserData(
    { tracking: { src: 'anuncio01', vid: 'visitante-42' } },
    new Date('2026-12-27T12:00:00Z'),
  );
  expect(withVid.external_id).toEqual([sha('visitante-42')]);
});

test('Item 2: sendCapiEvent sends test_event_code at top level and never leaks token', async () => {
  const bodies: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ events_received: 1 });
  }) as never;

  const ok = await sendCapiEvent(
    '1234567890',
    'EAAB-secret-token',
    { event_name: 'PageView', event_id: 'test_1', event_time: 1 },
    0,
    'TEST12345',
  );
  expect(ok).toEqual({ ok: true });
  expect(bodies[0].test_event_code).toBe('TEST12345');
  expect(
    (bodies[0].data as Record<string, unknown>[])[0].test_event_code,
  ).toBeUndefined();

  globalThis.fetch = (async () =>
    Response.json(
      { error: { code: 190, message: 'Invalid token EAAB-secret-token' } },
      { status: 400 },
    )) as never;
  const err = await sendCapiEvent(
    '1234567890',
    'EAAB-secret-token',
    { event_name: 'PageView' },
    0,
    'TEST12345',
  );
  expect(err).toEqual({ ok: false, error: 'Meta HTTP 400 (código 190)' });
  expect(JSON.stringify(err)).not.toContain('EAAB-secret-token');
});

test('buildTestEvent includes hashed external_id and event_source_url for Meta CAPI', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const event = buildTestEvent(now, 'https://checkout.simintpay.com/');

  expect(event.event_name).toBe('PageView');
  expect(event.event_id).toMatch(/^test_/);
  expect(event.event_time).toBe(Math.floor(now.getTime() / 1000));
  expect(event.action_source).toBe('website');
  expect(event.event_source_url).toBe('https://checkout.simintpay.com/');
  expect(event.user_data.client_user_agent).toBe('SimIntPay/TestEvent');
  expect(event.user_data.external_id).toEqual([sha(event.event_id)]);

  const fallback = buildTestEvent(now);
  expect(fallback.event_source_url).toBe('https://simintpay.com/');
});

test('Item 1: readTrackingConfig auto-enables StartTrial for legacy configs and respects opt-out in v2', () => {
  const legacy = readTrackingConfig({
    version: 1,
    events: ['PageView', 'Purchase'],
    consentMode: 'unless-rejected',
  });
  expect(legacy.events).toContain('StartTrial');

  const v2Off = validateTrackingConfig({
    version: 1,
    events: ['PageView', 'Purchase'],
    consentMode: 'unless-rejected',
  });
  expect(v2Off.events).not.toContain('StartTrial');

  const v2Read = readTrackingConfig({
    version: 2,
    schemaVersion: 2,
    events: ['PageView', 'Purchase'],
    consentMode: 'unless-rejected',
  });
  expect(v2Read.events).not.toContain('StartTrial');
});

test('Item 1: trialTracking pre-builds fbc at visit time, skips renewal=1, and expires IP/UA after 90 days', () => {
  const visitAt = new Date('2026-12-01T10:00:00Z');
  expect(
    buildTrialTracking({
      tracking: { renewal: '1', fbclid: 'abc123456789' },
      client: { ip: '203.0.113.1', userAgent: 'UA' },
      now: visitAt,
    }),
  ).toBeNull();

  const snapshot = buildTrialTracking({
    tracking: { fbclid: 'abc123456789', vid: 'v-1', consent: 'granted' },
    client: { ip: '203.0.113.1', userAgent: 'Mozilla/5.0' },
    now: visitAt,
  });
  expect(snapshot).not.toBeNull();
  expect(snapshot!.tracking.fbc).toBe(`fb.1.${visitAt.getTime()}.abc123456789`);

  const within90 = readTrialTracking(
    { trialTracking: snapshot },
    new Date('2027-01-15T10:00:00Z'),
  );
  expect(within90?.clientIp).toBe('203.0.113.1');
  expect(within90?.clientUserAgent).toBe('Mozilla/5.0');

  const after90 = readTrialTracking(
    { trialTracking: snapshot },
    new Date('2027-04-01T10:00:00Z'),
  );
  expect(after90?.clientIp).toBeNull();
  expect(after90?.clientUserAgent).toBeNull();
  expect(after90?.tracking.fbc).toBe(`fb.1.${visitAt.getTime()}.abc123456789`);
});
