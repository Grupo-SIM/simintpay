import { describe, test, expect } from 'bun:test';
import { platformWebhookEvent } from './platform-webhook.adapter';

describe('Provider webhook contracts', () => {
  test.each(['id', 'paymentId', 'order_id'])('DOM recognizes %s', (field) => {
    expect(
      platformWebhookEvent('DOM', {
        data: { [field]: 'payment', status: 'approved' },
      }),
    ).toEqual({ paymentId: 'payment', status: 'paid' });
  });
  test.each([
    null,
    {},
    { data: { id: 'payment', status: 'mystery' } },
    { data: { status: 'paid' } },
  ])('rejects malformed or unknown event before processing', (payload) => {
    expect(() => platformWebhookEvent('DOM', payload)).toThrow();
  });
  test('signed provider reference can correlate immediate canonical draft', () => {
    const reference = 'a'.repeat(64);
    expect(
      platformWebhookEvent('DOM', {
        data: { id: 'remote', status: 'paid', cod_external: reference },
      }),
    ).toEqual({
      paymentId: 'remote',
      status: 'paid',
      externalReference: reference,
    });
    expect(
      platformWebhookEvent('DOM', {
        data: {
          id: 'remote',
          status: 'paid',
          cod_external: 'legacy-or-untrusted-id',
        },
      }),
    ).not.toHaveProperty('externalReference');
    expect(
      platformWebhookEvent('DOM', {
        data: {
          id: 'remote',
          status: 'paid',
          cod_external: `pay_${reference}_2`,
        },
      }),
    ).toHaveProperty('externalReference', `pay_${reference}_2`);
  });
});
