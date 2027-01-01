import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Offer, type User } from '@prisma/client';
import { CartRecoverySettingsService } from '../src/modules/cart-recovery/cart-recovery-settings.service';
import {
  phoneHash,
  nextWindowTime,
} from '../src/modules/cart-recovery/cart-recovery.schedule';
import { RecoveryWorker } from '../src/modules/cart-recovery/cart-recovery.worker';
import { FixedTextSalesAgent } from '../src/modules/cart-recovery/sales-agent';
import { WhatsAppWebhookService } from '../src/modules/cart-recovery/whatsapp-webhook.service';
import { settleFinalNet } from '../src/modules/platform-core/link-settlement';

const url = process.env.CART_RECOVERY_TEST_DATABASE_URL;
if (url && new URL(url).hostname !== '127.0.0.1')
  throw new Error('Disposable local database required');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
const run = (name: string, body: () => Promise<void>) =>
  test.skipIf(!db)(name, body, 30_000);

class FakeMessenger {
  sent: { phone: string; text: string; session: string }[] = [];
  status = 'WORKING';
  configured = true;
  isConfigured() {
    return this.configured;
  }
  async sessionStatus() {
    return this.status;
  }
  async sendText(phone: string, text: string, session: string) {
    this.sent.push({ phone, text, session });
  }
}

let admin: User;
let seller: User;
let offer: Offer;

async function makeUser(role: 'ADMIN' | 'USER') {
  return db!.user.create({
    data: {
      name: role === 'ADMIN' ? 'Admin' : 'Vendedor',
      email: `${randomUUID()}@test.dev`,
      password: 'x',
      role,
      clientStatus: 'APPROVED',
      wallet: { create: {} },
    },
  });
}

async function makeOffer(ownerId: string) {
  const productId = randomUUID();
  return db!.offer.create({
    data: {
      ownerUserId: ownerId,
      createdByUserId: ownerId,
      code: `CR${randomUUID().slice(0, 8).toUpperCase()}`,
      name: 'Curso de teste',
      amountCents: 10000,
      acceptedMethods: ['PIX', 'CREDIT_CARD'],
      products: {
        create: {
          amountCents: 10000,
          product: {
            create: {
              id: productId,
              ownerUserId: ownerId,
              name: 'Curso de teste',
              amountCents: 10000,
            },
          },
        },
      },
    } as never,
  });
}

async function makeCart(
  over: Partial<{
    phone: string;
    step: string;
    createdAt: Date;
    transactionId: string;
  }> = {},
) {
  const phone = over.phone ?? '11999999999';
  const token = randomUUID();
  return db!.checkoutCart.create({
    data: {
      offerId: offer.id,
      sellerUserId: seller.id,
      customerName: 'Maria',
      customerEmail: 'maria@test.dev',
      customerPhone: phone,
      step: over.step ?? 'FORM',
      items: [{ kind: 'MAIN', name: 'Curso de teste', amountCents: 10000 }],
      amountCents: 10000,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      resumeToken: token,
      createdAt: over.createdAt ?? new Date(Date.now() - 3 * 60 * 60_000),
      ...(over.transactionId ? { transactionId: over.transactionId } : {}),
    },
  });
}

beforeAll(async () => {
  if (!db) return;
  admin = await makeUser('ADMIN');
  seller = await makeUser('USER');
  offer = await makeOffer(seller.id);
});

afterAll(async () => {
  await db?.$disconnect();
});

function worker(messenger: FakeMessenger) {
  return new RecoveryWorker(
    db as never,
    new CartRecoverySettingsService(db as never),
    messenger as never,
    new FixedTextSalesAgent(),
  );
}

run(
  'worker sends inside the window, freezes terms and schedules the next step',
  async () => {
    process.env.WHATSAPP_DRIVER = 'waha';
    process.env.WAHA_BASE_URL = 'http://127.0.0.1:1';
    process.env.CHECKOUT_BASE_URL = 'https://checkout.test';
    const now = new Date('2026-12-30T15:00:00Z'); // 12:00 in UTC-3
    await db!.cartRecoveryChannel.upsert({
      where: { id: 'default' },
      create: { id: 'default', phoneNumber: '+5511999999999' },
      update: { isActive: true },
    });
    const cart = await makeCart({
      createdAt: new Date(now.getTime() - 3 * 3600_000),
    });
    const fake = new FakeMessenger();
    const w = worker(fake);
    await w.createSequences(now);
    const seq = await db!.recoverySequence.findFirstOrThrow({
      where: { cartId: cart.id },
    });
    expect(seq.recoveryShareBps).toBe(5000);
    expect(seq.beneficiaryUserId).toBe(admin.id);
    await w.processDue(now);
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].text).toContain('Curso de teste');
    expect(fake.sent[0].text).toContain('retomada=');
    const message = await db!.recoveryMessage.findFirstOrThrow({
      where: { sequenceId: seq.id, direction: 'OUTBOUND' },
    });
    expect(message.state).toBe('SENT');
    const updated = await db!.recoverySequence.findUniqueOrThrow({
      where: { id: seq.id },
    });
    expect(updated.nextStep).toBe(2);
    expect(updated.nextStepAt?.getTime()).toBeGreaterThan(now.getTime());
    const after = await db!.checkoutCart.findUniqueOrThrow({
      where: { id: cart.id },
    });
    expect(after.contactedAt).toEqual(now);
  },
);

run(
  'worker skips opted-out buyers, disabled sellers and defers outside the window',
  async () => {
    const now = new Date('2026-12-30T15:00:00Z');
    const optedPhone = '11888887777';
    await db!.contactOptOut.create({
      data: { phoneHash: phoneHash(optedPhone) },
    });
    const optedCart = await makeCart({
      phone: optedPhone,
      createdAt: new Date(now.getTime() - 3 * 3600_000),
    });
    const fake = new FakeMessenger();
    const w = worker(fake);
    await w.createSequences(now);
    expect(
      await db!.recoverySequence.findFirst({ where: { cartId: optedCart.id } }),
    ).toBeNull();

    await db!.cartRecoverySettings.create({
      data: { scopeKey: `USER:${seller.id}`, enabled: false },
    });
    const disabledCart = await makeCart({
      phone: '11777776666',
      createdAt: new Date(now.getTime() - 3 * 3600_000),
    });
    await w.createSequences(now);
    expect(
      await db!.recoverySequence.findFirst({
        where: { cartId: disabledCart.id },
      }),
    ).toBeNull();
    await db!.cartRecoverySettings.deleteMany({
      where: { scopeKey: `USER:${seller.id}` },
    });
    await db!.checkoutCart.delete({ where: { id: disabledCart.id } });

    const night = new Date('2026-12-31T02:00:00Z'); // 23:00 local
    const nightCart = await makeCart({
      phone: '11666665555',
      createdAt: new Date(night.getTime() - 3 * 3600_000),
    });
    await w.createSequences(night);
    const seq = await db!.recoverySequence.findFirstOrThrow({
      where: { cartId: nightCart.id },
    });
    expect(seq.state).toBe('ACTIVE');
    const before = fake.sent.length;
    await w.processDue(night);
    expect(fake.sent.length).toBe(before);
    const deferred = await db!.recoverySequence.findUniqueOrThrow({
      where: { id: seq.id },
    });
    expect(deferred.nextStepAt).toEqual(nextWindowTime(night, -3, 9, 20));
  },
);

run('ambiguous send pauses the sequence and is never retried', async () => {
  process.env.WHATSAPP_DRIVER = 'waha';
  process.env.WAHA_BASE_URL = 'http://127.0.0.1:1';
  process.env.CHECKOUT_BASE_URL = 'https://checkout.test';
  const now = new Date('2026-12-30T15:00:00Z');
  await db!.cartRecoveryChannel.upsert({
    where: { id: 'default' },
    create: { id: 'default', phoneNumber: '+5511999999999' },
    update: { isActive: true },
  });
  const cart = await makeCart({
    phone: '11555554444',
    createdAt: new Date(now.getTime() - 3 * 3600_000),
  });
  const fake = new FakeMessenger();
  fake.sendText = async () => {
    throw new Error('timeout');
  };
  const w = worker(fake);
  await w.createSequences(now);
  await w.processDue(now);
  const seq = await db!.recoverySequence.findFirstOrThrow({
    where: { cartId: cart.id },
  });
  expect(seq.state).toBe('PAUSED');
  expect(seq.endedReason).toBe('unknown_delivery');
  const message = await db!.recoveryMessage.findFirstOrThrow({
    where: { sequenceId: seq.id },
  });
  expect(message.state).toBe('UNKNOWN');
  fake.sendText = async () => undefined;
  await w.processDue(now);
  expect(
    await db!.recoveryMessage.count({ where: { sequenceId: seq.id } }),
  ).toBe(1);
});

run(
  'an accepted message before payment yields the 50% share and full reversal returns it',
  async () => {
    const tx = await db!.transaction.create({
      data: {
        userId: seller.id,
        amount: 100,
        netAmount: 70,
        settlementBasis: 'FINAL_NET',
        status: 'PENDING',
        paymentMethod: 'PIX',
        description: 'Venda teste',
      },
    });
    const cart = await makeCart({ phone: '11444443333', transactionId: tx.id });
    const seq = await db!.recoverySequence.create({
      data: {
        cartId: cart.id,
        sellerUserId: seller.id,
        state: 'ACTIVE',
        nextStep: 2,
        recoveryShareBps: 5000,
        beneficiaryUserId: admin.id,
      },
    });
    await db!.recoveryMessage.create({
      data: {
        sequenceId: seq.id,
        direction: 'OUTBOUND',
        step: 1,
        body: 'Oi',
        state: 'SENT',
        sentAt: new Date(Date.now() - 60_000),
      },
    });
    await settleFinalNet(db as never, tx, 'COMPLETED', 'TEST');
    const allocation = await db!.recoveryAllocation.findFirstOrThrow({
      where: { transactionId: tx.id },
    });
    expect(allocation.amount.toString()).toBe('35');
    expect(allocation.state).toBe('AVAILABLE');
    const wallets = await db!.wallet.findMany({
      where: { userId: { in: [seller.id, admin.id] } },
    });
    const balance = (id: string) =>
      Number(wallets.find((w) => w.userId === id)?.balance ?? 0);
    expect(balance(seller.id)).toBe(35);
    expect(balance(admin.id)).toBe(35);

    const completed = await db!.transaction.findUniqueOrThrow({
      where: { id: tx.id },
    });
    await settleFinalNet(db as never, completed, 'REFUNDED', 'TEST');
    const reversed = await db!.recoveryAllocation.findFirstOrThrow({
      where: { transactionId: tx.id },
    });
    expect(reversed.state).toBe('REVERSED');
    const after = await db!.wallet.findMany({
      where: { userId: { in: [seller.id, admin.id] } },
    });
    expect(
      after.every(
        (w) => Number(w.balance) === 0 && Number(w.lockedBalance) === 0,
      ),
    ).toBe(true);
  },
);

run(
  'webhook opt-out blocks the buyer and duplicate deliveries are ignored',
  async () => {
    const phone = '11333332222';
    const cart = await makeCart({ phone });
    const seq = await db!.recoverySequence.create({
      data: {
        cartId: cart.id,
        sellerUserId: seller.id,
        state: 'ACTIVE',
        nextStep: 1,
        recoveryShareBps: 5000,
        beneficiaryUserId: admin.id,
      },
    });
    const service = new WhatsAppWebhookService(db as never);
    const first = await service.handleInbound({
      externalId: `wamid-${randomUUID()}`,
      phone: `55${phone}`,
      text: 'PARAR',
    });
    expect(first.handled).toBe('opt_out');
    const stopped = await db!.recoverySequence.findUniqueOrThrow({
      where: { id: seq.id },
    });
    expect(stopped.state).toBe('STOPPED');
    expect(stopped.endedReason).toBe('opt_out');
    expect(
      await db!.contactOptOut.findUnique({
        where: { phoneHash: phoneHash(phone) },
      }),
    ).not.toBeNull();
    const duplicateId = `wamid-${randomUUID()}`;
    await service.handleInbound({
      externalId: duplicateId,
      phone: `55${phone}`,
      text: 'oi',
    });
    const dup = await service.handleInbound({
      externalId: duplicateId,
      phone: `55${phone}`,
      text: 'oi',
    });
    expect(dup.handled).toBe('duplicate');
    expect(
      await db!.recoveryMessage.count({ where: { externalId: duplicateId } }),
    ).toBe(1);
  },
);

run(
  'multi-offer cart capture, resume and per-line seller recovery share',
  async () => {
    const platformTag = `CRP${randomUUID().slice(0, 6).toUpperCase()}`;
    const sellerA = await makeUser('USER');
    const sellerB = await makeUser('USER');
    await db!.platform.create({
      data: {
        tag: platformTag,
        name: 'Loja Multi',
        ownerUserId: admin.id,
      },
    });
    const offerA = await makeOffer(sellerA.id);
    const offerB = await makeOffer(sellerB.id);
    await db!.offer.updateMany({
      where: { id: { in: [offerA.id, offerB.id] } },
      data: { platformTag },
    });
    const cart = await db!.cart.create({
      data: {
        code: `CAR-${randomUUID().replace(/-/g, '').slice(0, 12)}`,
        platformTag,
        items: {
          create: [
            { offerId: offerA.id, position: 0 },
            { offerId: offerB.id, position: 1 },
          ],
        },
      },
    });
    const { CheckoutCartService } =
      await import('../src/modules/cart-recovery/checkout-cart.service');
    const service = new CheckoutCartService(
      db as never,
      new CartRecoverySettingsService(db as never),
    );
    const captured = await service.capture(
      cart.code,
      {
        customerName: 'Maria',
        customerEmail: 'multi@test.dev',
        customerPhone: '11912345678',
        customerDocument: '12345678909',
        bumpCodes: [],
      },
      {},
    );
    const stored = await db!.checkoutCart.findUniqueOrThrow({
      where: { id: captured.cartId },
    });
    expect(stored.cartId).toBe(cart.id);
    expect(stored.offerId).toBeNull();
    expect(stored.items).toHaveLength(2);
    const resumed = await service.resolveToken(captured.token);
    expect(resumed?.cartCode).toBe(cart.code);

    const tx = await db!.transaction.create({
      data: {
        userId: admin.id,
        amount: 200,
        netAmount: 100,
        settlementBasis: 'FINAL_NET',
        status: 'PENDING',
        paymentMethod: 'PIX',
        description: 'Carrinho teste',
        cartId: cart.id,
        financialSnapshot: {
          coproduction: {
            basis: 'NET',
            version: 0,
            product: 'ofertas',
            productId: cart.id,
            ownerUserId: admin.id,
            participants: [],
            lines: [
              {
                basis: 'NET',
                version: 0,
                product: 'ofertas',
                productId: offerA.id,
                ownerUserId: sellerA.id,
                participants: [],
                amountCents: 6000,
              },
              {
                basis: 'NET',
                version: 0,
                product: 'ofertas',
                productId: offerB.id,
                ownerUserId: sellerB.id,
                participants: [],
                amountCents: 4000,
              },
            ],
          },
        },
      },
    });
    await db!.checkoutCart.update({
      where: { id: captured.cartId },
      data: { transactionId: tx.id },
    });
    const seq = await db!.recoverySequence.create({
      data: {
        cartId: captured.cartId,
        sellerUserId: admin.id,
        platformTag,
        state: 'ACTIVE',
        nextStep: 2,
        recoveryShareBps: 5000,
        beneficiaryUserId: admin.id,
      },
    });
    await db!.recoveryMessage.create({
      data: {
        sequenceId: seq.id,
        direction: 'OUTBOUND',
        step: 1,
        body: 'Oi',
        state: 'SENT',
        sentAt: new Date(Date.now() - 60_000),
      },
    });
    await settleFinalNet(db as never, tx, 'COMPLETED', 'TEST');
    const allocations = await db!.recoveryAllocation.findMany({
      where: { transactionId: tx.id },
      orderBy: { payerUserId: 'asc' },
    });
    const byPayer = new Map(
      allocations.map((row) => [row.payerUserId, row.amount.toString()]),
    );
    expect(byPayer.get(sellerA.id)).toBe('30');
    expect(byPayer.get(sellerB.id)).toBe('20');
    expect(allocations.every((row) => row.userId === admin.id)).toBe(true);
  },
);

run(
  'third step creates a one-use coupon when the seller authorised a discount',
  async () => {
    process.env.WHATSAPP_DRIVER = 'waha';
    process.env.WAHA_BASE_URL = 'http://127.0.0.1:1';
    process.env.CHECKOUT_BASE_URL = 'https://checkout.test';
    const now = new Date('2026-12-30T15:00:00Z');
    await db!.cartRecoverySettings.upsert({
      where: { scopeKey: 'GLOBAL' },
      create: {
        scopeKey: 'GLOBAL',
        couponEnabled: true,
        maxDiscountPercent: 10,
      },
      update: { couponEnabled: true, maxDiscountPercent: 10 },
    });
    try {
      const cart = await makeCart({
        phone: '11222221111',
        createdAt: new Date(now.getTime() - 4 * 24 * 3600_000),
      });
      const seq = await db!.recoverySequence.create({
        data: {
          cartId: cart.id,
          sellerUserId: seller.id,
          state: 'ACTIVE',
          nextStep: 3,
          nextStepAt: now,
          recoveryShareBps: 5000,
          beneficiaryUserId: admin.id,
        },
      });
      const fake = new FakeMessenger();
      await worker(fake).processDue(now);
      const updatedCart = await db!.checkoutCart.findUniqueOrThrow({
        where: { id: cart.id },
      });
      expect(updatedCart.recoveryCouponCode).toMatch(/^VOLTEI[A-Z0-9]{6}$/);
      const voucher = await db!.voucher.findUniqueOrThrow({
        where: { code: updatedCart.recoveryCouponCode! },
      });
      expect(voucher.discountValue).toBe(10);
      expect(voucher.maxUsage).toBe(1);
      expect(voucher.applicablePlans).toEqual([offer.id]);
      const message = await db!.recoveryMessage.findFirstOrThrow({
        where: { sequenceId: seq.id, direction: 'OUTBOUND', step: 3 },
      });
      expect(message.body).toContain(updatedCart.recoveryCouponCode!);
      expect(message.body).toContain(
        `cupom=${updatedCart.recoveryCouponCode!}`,
      );
    } finally {
      await db!.cartRecoverySettings.deleteMany({
        where: { scopeKey: 'GLOBAL' },
      });
    }
  },
);
