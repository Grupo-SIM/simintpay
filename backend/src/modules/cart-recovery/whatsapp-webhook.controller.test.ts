import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { WahaWebhookController } from './whatsapp-webhook.controller';

const body = {
  event: 'message',
  session: 'default',
  payload: {
    id: 'msg-1',
    from: '5511999999999@c.us',
    fromMe: false,
    body: 'Oi',
  },
};

function req() {
  return { rawBody: Buffer.from(JSON.stringify(body)) } as never;
}

describe('WahaWebhookController', () => {
  const original = process.env.WAHA_WEBHOOK_SECRET;
  afterEach(() => {
    if (original === undefined) delete process.env.WAHA_WEBHOOK_SECRET;
    else process.env.WAHA_WEBHOOK_SECRET = original;
  });

  it('rejects when the secret is not configured', async () => {
    delete process.env.WAHA_WEBHOOK_SECRET;
    const inbound = { handleInbound: jest.fn() };
    const controller = new WahaWebhookController(inbound as never);
    await expect(
      controller.handle(undefined, undefined, req(), body),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(inbound.handleInbound).not.toHaveBeenCalled();
  });

  it('rejects a forged signature', async () => {
    process.env.WAHA_WEBHOOK_SECRET = 'secret';
    const inbound = { handleInbound: jest.fn() };
    const controller = new WahaWebhookController(inbound as never);
    await expect(
      controller.handle('deadbeef', 'beef', req(), body),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(inbound.handleInbound).not.toHaveBeenCalled();
  });

  it('accepts a valid sha512 HMAC and ignores fromMe messages', async () => {
    process.env.WAHA_WEBHOOK_SECRET = 'secret';
    const inbound = { handleInbound: jest.fn().mockResolvedValue({}) };
    const controller = new WahaWebhookController(inbound as never);
    const raw = JSON.stringify(body);
    const hmac = createHmac('sha512', 'secret').update(raw).digest('hex');
    await controller.handle(hmac, undefined, req(), body);
    expect(inbound.handleInbound).toHaveBeenCalledWith({
      externalId: 'msg-1',
      phone: '5511999999999',
      text: 'Oi',
      session: 'default',
    });
    await controller.handle(hmac, undefined, req(), {
      ...body,
      payload: { ...body.payload, fromMe: true },
    });
    expect(inbound.handleInbound).toHaveBeenCalledTimes(1);
  });

  it('accepts the sha256 signature header', async () => {
    process.env.WAHA_WEBHOOK_SECRET = 'secret';
    const inbound = { handleInbound: jest.fn().mockResolvedValue({}) };
    const controller = new WahaWebhookController(inbound as never);
    const raw = JSON.stringify(body);
    const sig = createHmac('sha256', 'secret').update(raw).digest('hex');
    await controller.handle(undefined, sig, req(), body);
    expect(inbound.handleInbound).toHaveBeenCalledTimes(1);
  });
});
