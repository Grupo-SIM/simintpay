import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { initializePlatformTaxasCache } from '../../platform-taxas/platform-taxas.store';
import { postDomCheckout, withCashbackScope } from './dom-checkout.acquirer';

const overrides: { tag: string; key: string; value: number }[] = [];
const client = {
  platformTaxaOverride: { findMany: async () => overrides },
  acquirerCatalogue: { findMany: async () => [] },
  acquirerWithdrawalFee: { findMany: async () => [] },
  acquirerFeeSchedule: { findMany: async () => [] },
};

const request = {
  payment: { payment_method: 'credit_card', total: 100 },
};

describe('DOM checkout cashback scope', () => {
  beforeEach(() => {
    overrides.length = 0;
  });
  afterEach(async () => {
    overrides.length = 0;
    await initializePlatformTaxasCache(client as never);
  });

  test('declares cashback_disabled when the platform scope is deactivated', async () => {
    overrides.push({ tag: 'ZERO-GRAU', key: 'CASHBACK_DOM_ATIVO', value: 0 });
    await initializePlatformTaxasCache(client as never);
    expect(withCashbackScope(request, 'ZERO_GRAU')).toEqual({
      payment: {
        payment_method: 'credit_card',
        total: 100,
        cashback_disabled: true,
      },
    });
  });

  test('platforms without an explicit opt-in charge with cashback disabled', async () => {
    await initializePlatformTaxasCache(client as never);
    expect(withCashbackScope(request, 'ZERO-GRAU')).toEqual({
      payment: {
        payment_method: 'credit_card',
        total: 100,
        cashback_disabled: true,
      },
    });
  });

  test('omits cashback_disabled only when the platform explicitly activated it', async () => {
    overrides.push({ tag: 'ZERO-GRAU', key: 'CASHBACK_DOM_ATIVO', value: 1 });
    await initializePlatformTaxasCache(client as never);
    expect(withCashbackScope(request, 'ZERO_GRAU')).toEqual(request);
  });

  test('sends the scoped flag to the configured DOM base URL', async () => {
    overrides.push({ tag: 'ZERO-GRAU', key: 'CASHBACK_DOM_ATIVO', value: 0 });
    await initializePlatformTaxasCache(client as never);
    const sent: { url?: string; body?: unknown } = {};
    const originalFetch = globalThis.fetch;
    const originalUrl = process.env.DOM_REAL_API_URL;
    process.env.DOM_REAL_API_URL = 'http://127.0.0.1:9999/checkout/production';
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent.url = url;
      sent.body = JSON.parse(String(init.body));
      return { ok: true, status: 200, json: async () => ({ id: 'tx-1' }) };
    }) as never;
    try {
      await postDomCheckout('token', request, 'ZERO_GRAU');
      expect(sent.url).toBe(
        'http://127.0.0.1:9999/checkout/production/transactions',
      );
      expect(sent.body).toMatchObject({
        payment: { cashback_disabled: true },
      });
    } finally {
      globalThis.fetch = originalFetch;
      if (originalUrl === undefined) delete process.env.DOM_REAL_API_URL;
      else process.env.DOM_REAL_API_URL = originalUrl;
    }
  });
});
