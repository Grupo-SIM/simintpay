import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test';
import { money, useEmptyCaches } from './offer-charge.fixture';
import { Acquirer } from '../../core/services/acquirer.enum';
import { acquirerCapabilities } from '../../core/services/acquirer-capabilities';
import { ExternalRefService } from '../billing-core/external-ref.service';
import { OfferCheckoutService } from './offer-checkout.service';
import {
  configureCheckoutPolicy,
  makeOffer,
  makeOfferDb,
  makeProduct,
} from './offer-checkout.fixture';

const oldToken = process.env.DOM_TOKEN;
beforeAll(useEmptyCaches);
beforeEach(() => {
  process.env.DOM_TOKEN = 'test-token';
});
afterEach(() => {
  if (oldToken === undefined) delete process.env.DOM_TOKEN;
  else process.env.DOM_TOKEN = oldToken;
});

const buyer = {
  customerName: 'Ana',
  customerEmail: 'buyer@example.test',
  customerDocument: '123.456.789-01',
  customerPhone: '(81) 99999-9999',
};
const card = { token: 'fake' } as never;

const prod = (id: string, name: string) => makeProduct({ id, name });
const fi = (
  productId: string,
  role: string,
  amountCents: number,
  over = {},
) => ({
  offerId: 'offer-1',
  productId,
  role,
  amountCents,
  isActive: true,
  ...over,
});

function setup(
  mainOver: Record<string, unknown> = {},
  funnelOver: (rows: any[]) => any[] = (r) => r,
  extraProducts: any[] = [],
) {
  const main = makeOffer({ amountCents: 10000, ...mainOver });
  const products = [
    prod('main-p', 'Curso'),
    prod('bump-p', 'Bump'),
    prod('up-p', 'Upsell X'),
    prod('down-p', 'Downsell'),
    ...extraProducts,
  ];
  const catalog = {
    products,
    offerProducts: [
      {
        offerId: 'offer-1',
        productId: 'main-p',
        amountCents: 10000,
        position: 0,
      },
    ],
    funnel: funnelOver([
      fi('bump-p', 'BUMP', 2000),
      fi('up-p', 'UPSELL', 5000),
      fi('down-p', 'DOWNSELL', 3000),
    ]),
  };
  const db = makeOfferDb(main, {}, [], catalog);
  configureCheckoutPolicy(db.prisma);
  let links = 0;
  const gateway: any = {
    createPaymentLink: async () => ({ id: `dom-link-${++links}` }),
    chargePaymentLink: async () => ({ id: 'dom-pay', status: 'pending' }),
  };
  const resolver: any = {
    acquirerForSlug: () => Acquirer.DOM,
    capabilitiesFor: acquirerCapabilities,
    byAcquirer: () => gateway,
  };
  const service = new OfferCheckoutService(
    db.prisma,
    { findById: async () => ({ id: 'owner' }) } as any,
    resolver,
    new ExternalRefService(db.prisma),
  );
  const charge = (code: string, over: Record<string, unknown> = {}) =>
    service.charge(code, {
      paymentMethod: 'credit_card',
      installments: 1,
      card,
      ...buyer,
      ...over,
    } as never);
  return { service, db, main, charge };
}

describe('offer funnel quotes use the configured financial policy', () => {
  test('offer + order bump (amount, net, fees)', async () => {
    const f = setup();
    const out = await f.charge(f.main.code, { bumpCodes: ['bump-p'] });
    expect(money(f.db.base.row()).amount).toBe(120);
    expect(out.amount).toBe(120);
    expect(f.db.base.row().description).toBe('Curso + Bump');
    expect(f.db.charges[0].amountCents).toBe(12000);
    expect(f.db.charges[0].snapshot.items.map((i: any) => i.role)).toEqual([
      'MAIN',
      'BUMP',
    ]);
    expect(f.db.charges[0].snapshot.items[0].productId).toBe('main-p');
    expect(f.main.usedCount).toBe(1);
  });

  test('an offer with several products charges one MAIN item each, summing the item prices', async () => {
    const f = setup({ amountCents: 15000 });
    f.db.products.push(prod('second-p', 'Segundo'));
    f.db.offerProducts.push({
      offerId: 'offer-1',
      productId: 'second-p',
      amountCents: 5000,
      position: 1,
    });
    f.db.offerProducts[0].amountCents = 10000;
    await f.charge(f.main.code);
    const items = f.db.charges[0].snapshot.items;
    expect(items.map((i: any) => [i.role, i.productId, i.amountCents])).toEqual(
      [
        ['MAIN', 'main-p', 10000],
        ['MAIN', 'second-p', 5000],
      ],
    );
    expect(f.db.charges[0].amountCents).toBe(15000);
  });

  test('upsell is quoted on its own price without consuming uses', async () => {
    const f = setup({ maxUses: 1 });
    const first = await f.charge(f.main.code);
    f.db.charges[0].status = 'PAID';
    f.db.charges[0].customerEmail = buyer.customerEmail;
    expect(f.main.usedCount).toBe(1);
    await f.charge(f.main.code, {
      parentChargeId: first.chargeId,
      funnelProductId: 'up-p',
    });
    expect(money(f.db.base.rows().at(-1)).amount).toBe(50);
    expect(f.main.usedCount).toBe(1);
    expect(f.db.charges[1].snapshot).toMatchObject({
      parentChargeId: first.chargeId,
      funnelRole: 'UPSELL',
      funnelProductId: 'up-p',
    });
    expect(f.db.charges[1].snapshot.items).toEqual([
      expect.objectContaining({
        role: 'UPSELL',
        productId: 'up-p',
        amountCents: 5000,
      }),
    ]);
    expect(f.db.base.rows().at(-1).description).toBe(
      'Curso | Upsell X | Upsell',
    );
  });
});

describe('funnel guards', () => {
  test('upsell needs a PAID parent of the same buyer and offer', async () => {
    const f = setup();
    const parent = await f.charge(f.main.code);
    const up = { parentChargeId: parent.chargeId, funnelProductId: 'up-p' };
    await expect(f.charge(f.main.code, up)).rejects.toThrow('não aprovado');
    f.db.charges[0].status = 'PAID';
    f.db.charges[0].customerEmail = 'other@x.dev';
    await expect(f.charge(f.main.code, up)).rejects.toThrow('outro comprador');
    f.db.charges[0].customerEmail = buyer.customerEmail;
    // O item precisa ser upsell/downsell do funil: um BUMP ou produto estranho não vale.
    for (const funnelProductId of ['bump-p', 'main-p', 'nope'])
      await expect(
        f.charge(f.main.code, {
          parentChargeId: parent.chargeId,
          funnelProductId,
        }),
      ).rejects.toThrow('não encontrada');
    await expect(
      f.charge(f.main.code, { ...up, parentChargeId: 'nope' }),
    ).rejects.toThrow('não aprovado');
  });

  test('a paid post-purchase item blocks its duplicate but allows other funnel items', async () => {
    const f = setup();
    const parent = await f.charge(f.main.code);
    f.db.charges[0].status = 'PAID';
    f.db.charges[0].customerEmail = buyer.customerEmail;
    const at = (funnelProductId: string) =>
      f.charge(f.main.code, {
        parentChargeId: parent.chargeId,
        funnelProductId,
      });
    await at('up-p');
    f.db.charges[1].status = 'PAID';
    await expect(at('up-p')).rejects.toThrow('já adquirida');
    await expect(at('down-p')).resolves.toHaveProperty('chargeId');
  });

  test('bumps must be listed by the main offer funnel, active and of the same owner', async () => {
    const stranger = setup(
      {},
      (rows) => [...rows, fi('alien-p', 'BUMP', 1000)],
      [makeProduct({ id: 'alien-p', ownerUserId: 'other' })],
    );
    for (const code of ['alien-p', 'up-p', 'NOPE'])
      await expect(
        stranger.charge(stranger.main.code, { bumpCodes: [code] }),
      ).rejects.toThrow('Order bump indisponível');
    const off = setup();
    off.db.products.find((p: any) => p.id === 'bump-p').isActive = false;
    await expect(
      off.charge(off.main.code, { bumpCodes: ['bump-p'] }),
    ).rejects.toThrow('Order bump indisponível');
    expect(off.db.charges).toHaveLength(0);
    expect(off.main.usedCount).toBe(0);
  });
});

describe('inactive funnel entries', () => {
  test('a bump entry with isActive=false cannot be charged', async () => {
    const f = setup({}, (rows) =>
      rows.map((r) => (r.role === 'BUMP' ? { ...r, isActive: false } : r)),
    );
    await expect(
      f.charge(f.main.code, { bumpCodes: ['bump-p'] }),
    ).rejects.toThrow('Order bump indisponível');
    expect(f.db.charges).toHaveLength(0);
  });

  test('an upsell entry with isActive=false is rejected, active ones still work', async () => {
    const f = setup({}, (rows) =>
      rows.map((r) => (r.role === 'UPSELL' ? { ...r, isActive: false } : r)),
    );
    const parent = await f.charge(f.main.code);
    f.db.charges[0].status = 'PAID';
    f.db.charges[0].customerEmail = buyer.customerEmail;
    await expect(
      f.charge(f.main.code, {
        parentChargeId: parent.chargeId,
        funnelProductId: 'up-p',
      }),
    ).rejects.toThrow('não encontrada');
    const ok = setup();
    await expect(
      ok.charge(ok.main.code, { bumpCodes: ['bump-p'] }),
    ).resolves.toHaveProperty('chargeId');
  });
});
