import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';

const ENV_KEYS = ['WHATSAPP_DRIVER', 'WAHA_BASE_URL'] as const;
const original = ENV_KEYS.map((key) => [key, process.env[key]] as const);

function serviceWith(channel: object | null) {
  return new CartRecoverySettingsService({
    cartRecoveryChannel: { findUnique: () => Promise.resolve(channel) },
  } as unknown as PrismaService);
}

describe('getChannel', () => {
  beforeEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
  });
  afterEach(() => {
    for (const [key, value] of original)
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });

  test('informa o provedor mesmo sem número cadastrado', async () => {
    expect(await serviceWith(null).getChannel()).toEqual({
      configured: false,
      channel: null,
      provider: { driver: null, baseUrlConfigured: false },
    });
  });

  test('informa o provedor configurado junto do número', async () => {
    process.env.WHATSAPP_DRIVER = 'waha';
    process.env.WAHA_BASE_URL = 'http://waha.test';
    const result = await serviceWith({
      phoneNumber: '+5511999999999',
      session: 'default',
      isActive: true,
      updatedByUserId: null,
      updatedAt: new Date(0),
    }).getChannel();
    expect(result.configured).toBe(true);
    expect(result.provider).toEqual({
      driver: 'waha',
      baseUrlConfigured: true,
    });
  });
});
