import { expect } from 'bun:test';
import { fixture, run } from '../../affiliate/tests/affiliate-fixture.test';
import { CheckoutTrackingService } from '../checkout-tracking.service';
import { PixelService } from '../pixel.service';

run(
  'tracking: erasure reaches the sales of either contact, only on the asking platform',
  async () => {
    const f = await fixture();
    const other = await fixture();
    const tracking = new CheckoutTrackingService(
      f.prisma as never,
      new PixelService(f.prisma as never),
    );
    const email = `${crypto.randomUUID()}@local.test`;
    const phone = `11${String(Date.now()).slice(-9)}`;
    const sale = async (
      platform: { id: string; tag: string },
      userId: string,
      customer: { customerEmail?: string; customerPhone?: string },
    ) => {
      const { id } = await f.prisma.transaction.create({
        data: {
          userId,
          amount: 100,
          netAmount: 90,
          status: 'PENDING',
          paymentMethod: 'PIX',
          platformTag: platform.tag,
          ...customer,
        } as never,
      });
      await f.prisma.checkoutTrackingContext.create({
        data: {
          transactionId: id,
          platformId: platform.id,
          clientIp: '203.0.113.7',
        },
      });
      await f.prisma.pixelEventOutbox.createMany({
        data: ['pending', 'delivered'].map((status) => ({
          eventId: `${id}-${status}`,
          eventName: 'Purchase',
          pixelId: '11111',
          scopeKey: `platform:${platform.id}`,
          level: 'platform',
          platformId: platform.id,
          transactionId: id,
          status,
          eventAt: new Date(),
        })),
      });
      return id;
    };
    const mine = [
      await sale(f.platform, f.owner.id, {
        customerEmail: email.toUpperCase(),
      }),
      await sale(f.platform, f.owner.id, { customerPhone: phone }),
    ];
    const kept = [
      await sale(f.platform, f.owner.id, { customerEmail: 'x@local.test' }),
      await sale(other.platform, other.owner.id, { customerEmail: email }),
    ];

    expect(
      (await tracking.eraseCheckoutTracking(f.platform.id, email, phone)).data,
    ).toEqual({
      sales: 2,
      checkoutTrackingContextsDeleted: 2,
      queuedEventsCancelled: 2,
    });
    const contexts = async (ids: string[]) =>
      f.prisma.checkoutTrackingContext.count({
        where: { transactionId: { in: ids } },
      });
    expect(await contexts(mine)).toBe(0);
    expect(await contexts(kept)).toBe(2);
    expect(
      await f.prisma.pixelEventOutbox.count({
        where: { transactionId: { in: kept }, status: 'pending' },
      }),
    ).toBe(2);
    await expect(tracking.eraseCheckoutTracking(f.platform.id)).rejects.toThrow(
      'Informe',
    );
  },
);
