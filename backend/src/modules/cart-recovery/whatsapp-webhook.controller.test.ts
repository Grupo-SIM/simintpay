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

let lidPhone: string | null | Error = null;
const messenger = {
  phoneOfLid: async () => {
    if (lidPhone instanceof Error) throw lidPhone;
    return lidPhone;
  },
};

function req(payload: unknown = body) {
  return { rawBody: Buffer.from(JSON.stringify(payload)) } as never;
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
    const controller = new WahaWebhookController(
      inbound as never,
      messenger as never,
    );
    await expect(
      controller.handle(undefined, undefined, req(), body),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(inbound.handleInbound).not.toHaveBeenCalled();
  });

  it('rejects a forged signature', async () => {
    process.env.WAHA_WEBHOOK_SECRET = 'secret';
    const inbound = { handleInbound: jest.fn() };
    const controller = new WahaWebhookController(
      inbound as never,
      messenger as never,
    );
    await expect(
      controller.handle('deadbeef', 'beef', req(), body),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(inbound.handleInbound).not.toHaveBeenCalled();
  });

  it('accepts a valid sha512 HMAC and ignores fromMe messages', async () => {
    process.env.WAHA_WEBHOOK_SECRET = 'secret';
    const inbound = { handleInbound: jest.fn().mockResolvedValue({}) };
    const controller = new WahaWebhookController(
      inbound as never,
      messenger as never,
    );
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
    const controller = new WahaWebhookController(
      inbound as never,
      messenger as never,
    );
    const raw = JSON.stringify(body);
    const sig = createHmac('sha256', 'secret').update(raw).digest('hex');
    await controller.handle(undefined, sig, req(), body);
    expect(inbound.handleInbound).toHaveBeenCalledTimes(1);
  });

  it('resolves hidden ids to the phone, ignores groups and lets WAHA retry a failed lookup', async () => {
    process.env.WAHA_WEBHOOK_SECRET = 'secret';
    const inbound = { handleInbound: jest.fn().mockResolvedValue({}) };
    const controller = new WahaWebhookController(
      inbound as never,
      messenger as never,
    );
    const send = (from: string) => {
      const event = {
        ...body,
        payload: { ...body.payload, from, body: 'PARAR' },
      };
      const hmac = createHmac('sha512', 'secret')
        .update(JSON.stringify(event))
        .digest('hex');
      return controller.handle(hmac, undefined, req(event), event);
    };
    await send('120363000000000000@g.us');
    lidPhone = null;
    await send('111111111111111@lid');
    expect(inbound.handleInbound).not.toHaveBeenCalled();
    lidPhone = new Error('offline');
    await expect(send('111111111111111@lid')).rejects.toThrow('offline');
    lidPhone = '551199999999';
    await send('111111111111111@lid');
    expect(inbound.handleInbound.mock.calls[0][0]).toMatchObject({
      phone: '551199999999',
      text: 'PARAR',
    });
  });
});
