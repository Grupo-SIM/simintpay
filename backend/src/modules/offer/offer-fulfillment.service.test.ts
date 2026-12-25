import { describe, expect, test } from 'bun:test';
import { markChargeSettled } from '../billing-core/charge-settlement';
import {
  OfferFulfillmentService,
  type DeliveryStep,
  type FulfillmentMarkers,
} from './offer-fulfillment.service';

function setup(
  fulfillment: Record<string, unknown> | null,
  over: {
    items?: unknown[];
    chargeStatus?: string;
    txStatus?: string;
    extraOffers?: any[];
    products?: any[];
  } = {},
) {
  const offer = {
    id: 'offer-1',
    name: 'Curso',
    amountCents: 10000,
    fulfillment,
  };
  const charge: any = {
    id: 'charge-1',
    offerId: 'offer-1',
    status: over.chargeStatus ?? 'PAID',
    transactionId: 'tx-1',
    customerEmail: 'ana@test.dev',
    customerName: 'Ana',
    customerDocument: '123.456.789-09',
    snapshot: { items: over.items },
  };
  const tx = {
    id: 'tx-1',
    status: over.txStatus ?? 'COMPLETED',
    paymentMethod: 'PIX',
  };
  const offers = [offer, ...(over.extraOffers ?? [])];
  const prisma: any = {
    charge: { findUnique: async () => charge },
    transaction: { findUnique: async () => tx },
    product: {
      findMany: async ({ where }: any) =>
        (over.products ?? []).filter((p) => where.id.in.includes(p.id)),
    },
    offer: {
      findUnique: async ({ where }: any) =>
        offers.find((o) => o.id === where.id) ?? null,
      findMany: async ({ where }: any) =>
        offers.filter((o) => where.id.in.includes(o.id)),
    },
  };
  const claimed = new Set<string>();
  const markers: FulfillmentMarkers = {
    claim: async (id: string, step: DeliveryStep) => {
      const key = `${id}:${step}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    release: async (id: string, step: DeliveryStep) => {
      claimed.delete(`${id}:${step}`);
    },
  };
  const emails: any[] = [];
  const email: any = {
    sendEbookAccessEmail: async (i: any) => emails.push(['ebook', i]),
    sendPaymentLinkFiles: async (i: any) => emails.push(['files', i]),
    sendPaymentLinkConfirmation: async (i: any) => emails.push(['confirm', i]),
  };
  const storage: any = {
    getReceiptBufferByStoredUrl: async () => ({ buffer: Buffer.from('pdf') }),
  };
  const service = new OfferFulfillmentService(prisma, markers, email, storage);
  return { service, emails, claimed, charge };
}

const full = {
  files: [
    { fileName: 'a.pdf', fileUrl: 'https://gateway.storjshare.io/a.pdf' },
  ],
  emailBody: 'Obrigado',
  redirectUrl: 'https://example.com/ok',
};

describe('OfferFulfillmentService', () => {
  test('PAID: sends the access e-mail with files and message', async () => {
    const f = setup(full);
    expect(
      await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' }),
    ).toBe('done');
    expect(f.emails).toHaveLength(1);
    expect(f.emails[0][0]).toBe('ebook');
    expect(f.emails[0][1]).toMatchObject({
      to: 'ana@test.dev',
      title: 'Curso',
      body: 'Obrigado',
      redirectUrl: 'https://example.com/ok',
    });
    expect(f.emails[0][1].attachments).toHaveLength(1);
  });

  test('a repeated settle does not re-send the e-mail', async () => {
    const f = setup(full);
    await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(f.emails).toHaveLength(1);
  });

  test('refund sends no e-mail', async () => {
    const f = setup(full, { txStatus: 'REFUNDED' });
    await f.service.deliver({ transactionId: 'tx-1', kind: 'REFUNDED' });
    expect(f.emails).toHaveLength(0);
  });

  test('waits (retry) while the settling commit is not visible yet', async () => {
    const f = setup(full, { chargeStatus: 'PENDING' });
    expect(
      f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' }),
    ).resolves.toBe('retry');
    const r = setup(full, { txStatus: 'COMPLETED' });
    expect(
      await r.service.deliver({ transactionId: 'tx-1', kind: 'REFUNDED' }),
    ).toBe('retry');
  });

  test('order bumps add their material and items; funnel offers deliver only their own material', async () => {
    const bump = {
      id: 'bump-1',
      name: 'Bônus',
      fulfillment: {
        emailBody: 'Bônus aqui',
        files: [
          { fileName: 'b.pdf', fileUrl: 'https://gateway.storjshare.io/b.pdf' },
        ],
      },
    };
    const f = setup(full, {
      extraOffers: [bump],
      items: [
        {
          role: 'MAIN',
          offerId: 'offer-1',
          title: 'Curso',
          amountCents: 10000,
        },
        { role: 'BUMP', offerId: 'bump-1', title: 'Bônus', amountCents: 2000 },
      ],
    });
    await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(f.emails[0][1].title).toBe('Curso + Bônus');
    expect(f.emails[0][1].body).toBe('Obrigado\n\n— Bônus —\nBônus aqui');
    expect(f.emails[0][1].attachments).toHaveLength(2);

    const up = {
      id: 'offer-1',
      items: [
        {
          role: 'UPSELL',
          offerId: 'offer-1',
          title: 'Curso',
          amountCents: 5000,
        },
      ],
    };
    const g = setup({ emailBody: 'Só upsell' }, { items: up.items });
    await g.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(g.emails[0][1]).toMatchObject({
      body: 'Só upsell',
      redirectUrl: null,
    });

    const h = setup(
      { emailBody: 'Com redirect', redirectUrl: 'https://x.test/up' },
      { items: up.items },
    );
    await h.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(h.emails[0][1].redirectUrl).toBe('https://x.test/up');

    const k = setup(
      { emailBody: 'Obrigado' },
      {
        extraOffers: [
          {
            ...bump,
            fulfillment: {
              ...bump.fulfillment,
              redirectUrl: 'https://x.test/bump',
            },
          },
        ],
        items: [
          {
            role: 'MAIN',
            offerId: 'offer-1',
            title: 'Curso',
            amountCents: 10000,
          },
          {
            role: 'BUMP',
            offerId: 'bump-1',
            title: 'Bônus',
            amountCents: 2000,
          },
        ],
      },
    );
    await k.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(k.emails[0][1].redirectUrl).toBe('https://x.test/bump');

    const m = setup(full, {
      extraOffers: [
        {
          ...bump,
          fulfillment: {
            ...bump.fulfillment,
            redirectUrl: 'https://x.test/bump',
          },
        },
      ],
      items: [
        {
          role: 'MAIN',
          offerId: 'offer-1',
          title: 'Curso',
          amountCents: 10000,
        },
        { role: 'BUMP', offerId: 'bump-1', title: 'Bônus', amountCents: 2000 },
      ],
    });
    await m.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(m.emails[0][1].redirectLinks).toEqual([
      { title: 'Curso', url: 'https://example.com/ok' },
      { title: 'Bônus', url: 'https://x.test/bump' },
    ]);
  });

  test('without fulfillment nothing is sent', async () => {
    const f = setup(null);
    await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(f.emails).toHaveLength(0);
  });
});

describe('markChargeSettled hook', () => {
  test('notifies listeners on the first PAID and on refunds, never on repeats', async () => {
    const { onChargeSettled } =
      await import('../billing-core/charge-settlement');
    const events: unknown[] = [];
    const off = onChargeSettled((e) => events.push(e));
    let pending = true;
    const p: any = {
      charge: {
        updateMany: async () => {
          const count = pending ? 1 : 0;
          pending = false;
          return { count };
        },
      },
    };
    await markChargeSettled(p, 'tx', 'COMPLETED');
    await markChargeSettled(p, 'tx', 'COMPLETED');
    await markChargeSettled(p, 'tx', 'FAILED');
    await markChargeSettled(p, 'tx', 'REFUNDED');
    off();
    await markChargeSettled(p, 'tx', 'CHARGEBACK');
    expect(events).toEqual([
      { transactionId: 'tx', kind: 'PAID' },
      { transactionId: 'tx', kind: 'REFUNDED' },
    ]);
  });
});

describe('pedido com vários produtos', () => {
  const product = (n: number, over: Record<string, unknown> = {}) => ({
    id: `p${n}`,
    name: `Produto ${n}`,
    emailBody: `Texto ${n}`,
    redirectUrl: null,
    files: [
      {
        fileName: `p${n}.pdf`,
        fileUrl: `https://gateway.storjshare.io/p${n}.pdf`,
      },
    ],
    ...over,
  });
  const item = (n: number, role = 'MAIN') => ({
    role,
    offerId: 'offer-1',
    productId: `p${n}`,
    title: `Produto ${n}`,
    amountCents: 1000 * n,
  });

  test('5 produtos entregáveis geram um único e-mail com os 5 materiais', async () => {
    const f = setup(null, {
      products: [1, 2, 3, 4, 5].map((n) => product(n)),
      items: [1, 2, 3, 4, 5].map((n) => item(n)),
    });
    expect(
      await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' }),
    ).toBe('done');
    expect(f.emails).toHaveLength(1);
    const [kind, mail] = f.emails[0];
    expect(kind).toBe('ebook');
    expect(mail.attachments.map((a: any) => a.filename)).toEqual([
      'p1.pdf',
      'p2.pdf',
      'p3.pdf',
      'p4.pdf',
      'p5.pdf',
    ]);
    for (const n of [1, 2, 3, 4, 5]) expect(mail.body).toContain(`Texto ${n}`);
    expect(mail.title).toBe(
      'Curso + Produto 2 + Produto 3 + Produto 4 + Produto 5',
    );
  });

  test('repetir o evento de pagamento não reenvia o e-mail', async () => {
    const f = setup(null, {
      products: [1, 2, 3].map((n) => product(n)),
      items: [1, 2, 3].map((n) => item(n)),
    });
    const paid = { transactionId: 'tx-1', kind: 'PAID' as const };
    await f.service.deliver(paid);
    await f.service.deliver(paid);
    expect(f.emails).toHaveLength(1);
  });

  test('produto principal único mantém o texto puro e bumps levam o título', async () => {
    const f = setup(null, {
      products: [product(1), product(2)],
      items: [item(1), item(2, 'BUMP')],
    });
    await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(f.emails).toHaveLength(1);
    expect(f.emails[0][1].body).toBe('Texto 1\n\n— Produto 2 —\nTexto 2');
  });

  test('upsell entrega só o material do próprio produto', async () => {
    const f = setup(null, {
      products: [product(1), product(2)],
      items: [item(2, 'UPSELL')],
    });
    await f.service.deliver({ transactionId: 'tx-1', kind: 'PAID' });
    expect(f.emails).toHaveLength(1);
    expect(f.emails[0][1].attachments.map((a: any) => a.filename)).toEqual([
      'p2.pdf',
    ]);
    expect(f.emails[0][1].body).toBe('Texto 2');
  });
});
