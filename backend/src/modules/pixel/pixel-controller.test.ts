import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common/enums/request-method.enum';
import { describe, expect, it } from 'bun:test';
import { CheckoutTrackingService } from './checkout-tracking.service';
import { PixelController, PlatformPixelsController } from './pixel.controller';

describe('PlatformPixelsController routes and contract', () => {
  it('mounts pixel-events and checkout-tracking/erase on /platforms/:tag with pixels:read', () => {
    expect(Reflect.getMetadata(PATH_METADATA, PlatformPixelsController)).toBe(
      'platforms/:tag',
    );
    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        PlatformPixelsController.prototype.pixelEvents,
      ),
    ).toBe('pixel-events');
    expect(
      Reflect.getMetadata(
        METHOD_METADATA,
        PlatformPixelsController.prototype.pixelEvents,
      ),
    ).toBe(RequestMethod.GET);
    expect(
      Reflect.getMetadata(
        'platform-operation',
        PlatformPixelsController.prototype.pixelEvents,
      ),
    ).toBe('pixels:read');

    expect(
      Reflect.getMetadata(
        PATH_METADATA,
        PlatformPixelsController.prototype.eraseCheckoutTracking,
      ),
    ).toBe('checkout-tracking/erase');
    expect(
      Reflect.getMetadata(
        METHOD_METADATA,
        PlatformPixelsController.prototype.eraseCheckoutTracking,
      ),
    ).toBe(RequestMethod.POST);
    expect(
      Reflect.getMetadata(
        'platform-operation',
        PlatformPixelsController.prototype.eraseCheckoutTracking,
      ),
    ).toBe('pixels:read');

    // Must not exist on the session-authenticated PixelController (/comissoes/rastreio).
    expect('pixelEvents' in PixelController.prototype).toBe(false);
    expect('eraseCheckoutTracking' in PixelController.prototype).toBe(false);
  });

  it('rejects browser sessions and delivery credentials on pixel-events and erase', () => {
    const controller = new PlatformPixelsController({} as never, {} as never);
    const sessionReq = {
      platformContext: { id: 'p1', tag: 'RASTREWIN' },
      user: { authMode: 'session' },
    } as never;
    const deliveryReq = {
      platformContext: {
        id: 'p1',
        tag: 'RASTREWIN',
        delivery: { credentialId: 'c1' },
      },
    } as never;

    expect(() => controller.pixelEvents(sessionReq, 'tx1')).toThrow(
      ForbiddenException,
    );
    expect(() => controller.pixelEvents(deliveryReq, 'tx1')).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.eraseCheckoutTracking(sessionReq, { email: 'a@b.com' }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.eraseCheckoutTracking(deliveryReq, { email: 'a@b.com' }),
    ).toThrow(ForbiddenException);
  });
});

describe('CheckoutTrackingService.deliveriesByOrder', () => {
  it('accepts batched orderIds and maps rows to the TrackSIM contract', async () => {
    let seenWhere: unknown;
    const deliveredAt = new Date('2026-12-27T12:00:00.000Z');
    const prisma = {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          pixelEventOutbox: {
            findMany: async (args: { where: unknown }) => {
              seenWhere = args.where;
              return [
                {
                  attempts: 1,
                  deliveredAt,
                  eventId: 'purchase_tx1',
                  eventName: 'Purchase',
                  lastError: null,
                  level: 'platform',
                  pixelId: '111111',
                  status: 'delivered',
                  transactionId: 'tx1',
                },
                {
                  attempts: 3,
                  deliveredAt: null,
                  eventId: 'purchase_tx2',
                  eventName: 'Purchase',
                  lastError: 'Meta HTTP 400',
                  level: 'affiliate',
                  pixelId: '222222',
                  status: 'failed',
                  transactionId: 'tx2',
                },
              ];
            },
          },
        }),
    };
    const service = new CheckoutTrackingService(prisma as never, {} as never);

    const res = await service.deliveriesByOrder('plat-1', [
      ' tx1 ',
      'tx2,tx1',
      '',
    ]);

    expect(seenWhere).toEqual({
      platformId: 'plat-1',
      transactionId: { in: ['tx1', 'tx2'] },
    });
    expect(res).toEqual({
      data: {
        events: [
          {
            attempts: 1,
            deliveredAt: '2026-12-27T12:00:00.000Z',
            error: null,
            event: 'Purchase',
            eventId: 'purchase_tx1',
            level: 'platform',
            orderId: 'tx1',
            pixelId: '111111',
            status: 'delivered',
          },
          {
            attempts: 3,
            deliveredAt: null,
            error: 'Meta HTTP 400',
            event: 'Purchase',
            eventId: 'purchase_tx2',
            level: 'affiliate',
            orderId: 'tx2',
            pixelId: '222222',
            status: 'failed',
          },
        ],
      },
    });
  });

  it('returns empty events without querying when no orderId is provided', async () => {
    let called = false;
    const prisma = {
      $transaction: async () => {
        called = true;
      },
    };
    const service = new CheckoutTrackingService(prisma as never, {} as never);

    expect(await service.deliveriesByOrder('plat-1', undefined)).toEqual({
      data: { events: [] },
    });
    expect(await service.deliveriesByOrder('plat-1', ['  ', ''])).toEqual({
      data: { events: [] },
    });
    expect(called).toBe(false);
  });
});
