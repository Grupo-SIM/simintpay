import { describe, expect, test } from 'bun:test';
import {
  addBump,
  applyPreset,
  bumpPayload,
  bumpsProblem,
  formFromOffer,
  formFromPreset,
  moveBump,
  newProductRow,
  offerPayload,
  patchBump,
  productsOriginalTotalCents,
  productsPayload,
  productsProblem,
  productsTotalCents,
  removeBump,
  renewalModeOf,
  setBumpRole,
  toDateInput,
  unsafeUrlReason,
  validateOfferForm,
  type FormBump,
  type OfferForm,
} from './offer-form';
import type { Offer } from './offers';

const priced = (form: OfferForm, cents = 5000): OfferForm => ({
  ...form,
  products: [newProductRow({ name: 'P', amountCents: cents })],
});
const base = priced({ ...formFromPreset('ONE_TIME'), name: 'X' });
const bump = (extra: Partial<FormBump> = {}): FormBump => ({
  key: 'k',
  productId: 'p',
  name: 'P',
  role: 'BUMP',
  amountCents: 1000,
  ...extra,
});

describe('presets', () => {
  test('modelo de boleto preenche só o meio de pagamento', () => {
    const form = formFromPreset('BOLETO');
    expect(form.methods).toEqual(['BOLETO']);
    expect(form.renewalMode).toBe('NONE');
    expect(form.products).toHaveLength(1);
  });

  test('aplicar modelo mantém nome, produtos e limites', () => {
    const form = { ...base, name: 'Curso' };
    const next = applyPreset(form, 'CARD_SUBSCRIPTION');
    expect(next).toMatchObject({
      name: 'Curso',
      renewalMode: 'AUTO_CHARGE',
      methods: ['CREDIT_CARD', 'DEBIT_CARD'],
    });
    expect(next.products).toBe(form.products);
  });
});

describe('produtos da oferta', () => {
  test('total é a soma e o "de" total só aparece quando supera o total', () => {
    const a = newProductRow({ amountCents: 1000, originalAmountCents: 1500 });
    const b = newProductRow({ amountCents: 500 });
    expect(productsTotalCents([a, b])).toBe(1500);
    expect(productsOriginalTotalCents([a, b])).toBe(2000);
    expect(productsOriginalTotalCents([b])).toBeNull();
    // "de" inválido (<= preço) não infla o total "de".
    expect(
      productsOriginalTotalCents([{ ...a, originalAmountCents: 900 }, b]),
    ).toBeNull();
  });

  test('validação espelha o backend', () => {
    const ok = newProductRow({ productId: 'a', amountCents: 100 });
    expect(productsProblem([], 'X')).toMatch(/ao menos um produto/);
    expect(productsProblem([ok], 'X')).toBeNull();
    expect(productsProblem([ok, { ...ok, key: 'z' }], 'X')).toMatch(/repetido/);
    expect(productsProblem([newProductRow({ amountCents: 100 })], ' ')).toMatch(
      /nome do produto/,
    );
    // Produto novo sem nome herda o nome da oferta.
    expect(
      productsProblem([newProductRow({ amountCents: 100 })], 'Oferta'),
    ).toBeNull();
    expect(productsProblem([{ ...ok, amountCents: 0 }], 'X')).toMatch(/valor/);
    expect(productsProblem([{ ...ok, originalAmountCents: 100 }], 'X')).toMatch(
      /"de"/,
    );
  });

  test('payload: existente por id, novo por nome (ou nome da oferta)', () => {
    expect(
      productsPayload(
        [
          newProductRow({
            productId: 'a',
            name: 'ignorado',
            amountCents: 100,
            originalAmountCents: 200,
          }),
          newProductRow({ name: ' Novo ', amountCents: 300 }),
          newProductRow({ amountCents: 400 }),
        ],
        'Oferta',
      ),
    ).toEqual([
      { productId: 'a', amountCents: 100, originalAmountCents: 200 },
      { name: 'Novo', amountCents: 300 },
      { name: 'Oferta', amountCents: 400 },
    ]);
  });
});

describe('validateOfferForm (espelha offer.validator.ts)', () => {
  test('nome, produtos, meios e parcelas', () => {
    expect(validateOfferForm({ ...base, name: ' ' })).toMatch(/nome/);
    expect(
      validateOfferForm({ ...base, products: [], amountCents: 0 }),
    ).toMatch(/valor da oferta/);
    expect(validateOfferForm(priced(base, 0))).toMatch(/valor/);
    expect(validateOfferForm(priced(base, 1))).toBeNull();
    expect(validateOfferForm({ ...base, methods: [] })).toMatch(/forma/);
    expect(
      validateOfferForm({ ...base, methods: ['PIX'], maxInstallments: '3' }),
    ).toBeNull();
    expect(validateOfferForm({ ...base, maxInstallments: '13' })).toMatch(
      /1x e 12x/,
    );
  });

  test('recorrência: intervalo, repetições e dias', () => {
    const rec = priced({ ...formFromPreset('CARD_SUBSCRIPTION'), name: 'C' });
    expect(validateOfferForm(rec)).toBeNull();
    expect(validateOfferForm({ ...rec, intervalCount: '0' })).toMatch(
      /intervalo/,
    );
    expect(validateOfferForm({ ...rec, trialDays: '-1' })).toMatch(/teste/);
    expect(validateOfferForm({ ...rec, graceDays: '1.5' })).toMatch(/carência/);
    expect(validateOfferForm({ ...base, maxUses: '0' })).toMatch(/usos/);
  });

  test('funil e boleto', () => {
    expect(
      validateOfferForm({
        ...base,
        bumps: [bump({ role: 'DOWNSELL' })],
      }),
    ).toMatch(/upsell/);
    expect(
      validateOfferForm({
        ...base,
        products: [newProductRow({ productId: 'p', amountCents: 100 })],
        bumps: [bump()],
      }),
    ).toMatch(/pedido não pode repetir/);
    const boleto = {
      ...base,
      methods: ['BOLETO' as const],
      maxInstallments: '1',
    };
    expect(validateOfferForm({ ...boleto, boletoDueDays: '91' })).toMatch(
      /0 e 90/,
    );
    expect(validateOfferForm({ ...boleto, boletoDueDays: '90' })).toBeNull();
    // Sem boleto o campo é ignorado.
    expect(validateOfferForm({ ...base, boletoDueDays: '500' })).toBeNull();
  });
});

describe('unsafeUrlReason', () => {
  test.each([
    ['not a url', 'URL inválida'],
    ['ftp://a.com', 'Use uma URL http(s)'],
    ['https://u:p@a.com', 'A URL não pode conter credenciais'],
    ['http://intranet', 'Host não permitido'],
    ['http://app.internal', 'Host não permitido'],
    ['http://10.0.0.1/x', 'Endereço de rede interna não permitido'],
    ['http://169.254.169.254', 'Endereço de rede interna não permitido'],
    ['http://[::1]/', 'Endereço de rede interna não permitido'],
  ])('%s', (url, reason) => {
    expect(unsafeUrlReason(url)).toBe(reason);
  });
  test('aceita host público', () => {
    expect(unsafeUrlReason('https://hooks.example.com/x?y=1')).toBeNull();
    expect(unsafeUrlReason('http://8.8.8.8/x')).toBeNull();
  });
});

describe('funil', () => {
  test('sem limite de quantidade, downsell exige upsell, produto repetido', () => {
    let bumps: FormBump[] = [];
    for (let i = 0; i < 5; i++) {
      const r = addBump(bumps, { productId: `b${i}`, name: 'B' }, 'BUMP');
      if ('error' in r) throw new Error(r.error);
      bumps = r.bumps;
    }
    expect(
      'error' in addBump(bumps, { productId: 'b5', name: 'B' }, 'BUMP'),
    ).toBe(false);
    expect(addBump(bumps, { productId: 'b0', name: 'B' }, 'BUMP')).toEqual({
      error: 'Produto repetido no funil.',
    });
    expect(addBump([], { productId: 'd', name: 'D' }, 'DOWNSELL')).toEqual({
      error: 'O downsell exige um upsell configurado.',
    });
    const up = addBump([], { productId: 'u', name: 'U' }, 'UPSELL');
    if ('error' in up) throw new Error(up.error);
    expect(removeBump(up.bumps, up.bumps[0].key)).toEqual([]);
    // Produtos novos (sem id) não colidem entre si; produto do pedido não repete no funil.
    expect(
      'error' in addBump(up.bumps, { productId: null, name: 'Novo' }, 'BUMP'),
    ).toBe(false);
    expect(addBump([], { productId: 'o', name: 'O' }, 'BUMP', ['o'])).toEqual({
      error: 'Um produto do pedido não pode repetir no funil.',
    });
  });

  test('entrada: nome, valor, chamada, "de" e cronômetro', () => {
    const up = bump({ role: 'UPSELL' });
    expect(bumpsProblem([bump({ productId: null, name: ' ' })])).toMatch(
      /nome do produto novo/,
    );
    expect(bumpsProblem([bump({ amountCents: 0 })])).toMatch(/valor do item/);
    expect(bumpsProblem([{ ...up, countdownSeconds: 29 }])).toMatch(
      /entre 30 e 3600/,
    );
    expect(bumpsProblem([{ ...up, countdownSeconds: 3601 }])).toMatch(
      /entre 30 e 3600/,
    );
    expect(bumpsProblem([{ ...up, countdownSeconds: 30 }])).toBeNull();
    expect(bumpsProblem([bump({ countdownSeconds: 60 })])).toBe(
      'O cronômetro vale só para upsell e downsell.',
    );
    expect(bumpsProblem([{ ...up, headline: 'x'.repeat(121) }])).toMatch(/120/);
    expect(bumpsProblem([{ ...up, originalAmountCents: 1000 }])).toMatch(
      /maior que o valor/,
    );
    expect(bumpsProblem([{ ...up, originalAmountCents: 1500 }])).toBeNull();
  });

  test('papel, edição e reordenação mantêm campos e posição', () => {
    const list: FormBump[] = [
      bump({
        key: 'a',
        productId: 'a',
        role: 'UPSELL',
        countdownSeconds: 60,
        headline: 'Oi',
      }),
      bump({ key: 'b', productId: 'b' }),
      bump({ key: 'c', productId: 'c', isActive: false }),
    ];
    const r = setBumpRole(list, 'a', 'BUMP');
    if ('error' in r) throw new Error(r.error);
    expect(r.bumps[0]).toEqual(
      bump({ key: 'a', productId: 'a', headline: 'Oi' }),
    );
    expect(moveBump(list, 'c', -1).map((b) => b.key)).toEqual(['a', 'c', 'b']);
    expect(moveBump(list, 'a', -1)).toBe(list);
    expect(moveBump(list, 'c', 1)).toBe(list);
    expect(patchBump(list, 'b', { isActive: false })[1].isActive).toBe(false);
    expect(patchBump(list, 'b', { amountCents: 7 })[1].amountCents).toBe(7);
  });

  test('payload: produto existente por id, novo por nome, só campos preenchidos', () => {
    expect(
      bumpPayload(
        bump({
          productId: 'a',
          role: 'UPSELL',
          amountCents: 3000,
          headline: '  Espere  ',
          originalAmountCents: 5000,
          countdownSeconds: 90,
          isActive: true,
        }),
      ),
    ).toEqual({
      productId: 'a',
      role: 'UPSELL',
      amountCents: 3000,
      headline: 'Espere',
      originalAmountCents: 5000,
      countdownSeconds: 90,
    });
    expect(
      bumpPayload(
        bump({
          productId: null,
          name: ' Novo ',
          headline: ' ',
          isActive: false,
        }),
      ),
    ).toEqual({
      name: 'Novo',
      role: 'BUMP',
      amountCents: 1000,
      isActive: false,
    });
  });
});

describe('offerPayload', () => {
  test('criação de compra única: plataforma, produtos, sem intervalo nem nulos', () => {
    const form = { ...base, name: ' Mentoria ' };
    const created = offerPayload(form, { platformTag: 'GLOBAL' });
    expect(created).toMatchObject({
      platformTag: 'GLOBAL',
      name: 'Mentoria',
      products: [{ name: 'P', amountCents: 5000 }],
      renewalMode: 'NONE',
    });
    for (const key of [
      'amountCents',
      'intervalType',
      'fulfillment',
      'funnel',
      'metadata',
      'description',
      'expiresAt',
      'maxUses',
    ])
      expect(key in created).toBe(false);
    expect('platformTag' in offerPayload(form)).toBe(false);
  });

  test('recorrente envia intervalo, repetições e dias', () => {
    const form = priced({
      ...formFromPreset('CARD_SUBSCRIPTION'),
      name: 'Clube',
      repetitions: '12',
      trialDays: '7',
      retryDays: '2',
      graceDays: '3',
    });
    expect(offerPayload(form, { platformTag: 'G' })).toMatchObject({
      renewalMode: 'AUTO_CHARGE',
      intervalType: 'MONTH',
      intervalCount: 1,
      repetitions: 12,
      trialDays: 7,
      retryDays: 2,
      graceDays: 3,
    });
  });

  test('funil completo vai na criação quando existe e sempre na edição ([] limpa)', () => {
    const form = { ...base, bumps: [bump({ productId: 'o1' })] };
    expect(offerPayload(form, { platformTag: 'G' }).funnel).toEqual([
      { productId: 'o1', role: 'BUMP', amountCents: 1000 },
    ]);
    expect(offerPayload(base).funnel).toEqual([]);
  });

  test('boleto grava vencimento e flag de endereço; sem boleto remove as chaves', () => {
    const boleto = {
      ...base,
      methods: ['BOLETO' as const],
      boletoDueDays: '5',
    };
    expect(offerPayload(boleto, { platformTag: 'G' }).metadata).toEqual({
      boletoDueDays: 5,
      requiresBuyerAddress: true,
    });
    const edited = {
      ...base,
      keep: {
        metadata: { other: 1, boletoDueDays: 9, requiresBuyerAddress: true },
      },
    };
    expect(offerPayload(edited).metadata).toEqual({ other: 1 });
  });

  test('edição limpa campos vazios com null (e repetições com 0)', () => {
    const payload = offerPayload(
      priced({ ...formFromPreset('CARD_SUBSCRIPTION'), name: 'C' }),
    );
    expect(payload).toMatchObject({
      repetitions: 0,
      trialDays: null,
      retryDays: null,
      graceDays: null,
      expiresAt: null,
      maxUses: null,
      metadata: {},
    });
  });

  test('validade vira ISO ao fim do dia local', () => {
    const payload = offerPayload(
      { ...base, expiresAt: '2026-12-31' },
      {
        platformTag: 'G',
      },
    );
    expect(new Date(payload.expiresAt as string).getTime()).toBe(
      new Date('2026-12-31T23:59:59').getTime(),
    );
  });
});

describe('formFromOffer', () => {
  const offer = {
    name: 'N',
    description: null,
    amountCents: 4990,
    acceptedMethods: ['BOLETO', 'PIX'],
    maxInstallments: 1,
    renewalMode: 'NONE',
    intervalType: null,
    intervalCount: null,
    repetitions: null,
    trialDays: null,
    retryDays: null,
    graceDays: null,
    expiresAt: null,
    maxUses: 5,
    products: [
      {
        productId: 'p1',
        name: 'A',
        amountCents: 3000,
        originalAmountCents: 4000,
      },
      {
        productId: 'p2',
        name: 'B',
        amountCents: 1990,
        originalAmountCents: null,
      },
    ],
    funnel: [
      {
        productId: 'x',
        name: 'X',
        role: 'UPSELL',
        amountCents: 900,
        originalAmountCents: null,
        headline: null,
        countdownSeconds: 60,
        isActive: true,
      },
    ],
    metadata: { boletoDueDays: 4, requiresBuyerAddress: true, custom: true },
  } as unknown as Offer;

  test('hidrata produtos, funil, boleto e preserva metadata desconhecido', () => {
    const form = formFromOffer(offer);
    expect(form).toMatchObject({ maxUses: '5', boletoDueDays: '4' });
    expect(form.products.map((p) => [p.productId, p.amountCents])).toEqual([
      ['p1', 3000],
      ['p2', 1990],
    ]);
    expect(productsTotalCents(form.products)).toBe(4990);
    expect(form.bumps).toHaveLength(1);
    expect(form.bumps[0]).toMatchObject({
      productId: 'x',
      role: 'UPSELL',
      amountCents: 900,
      countdownSeconds: 60,
    });
    const payload = offerPayload(form);
    expect(payload.funnel).toEqual([
      {
        productId: 'x',
        role: 'UPSELL',
        amountCents: 900,
        countdownSeconds: 60,
      },
    ]);
    expect(payload.metadata).toEqual({
      custom: true,
      boletoDueDays: 4,
      requiresBuyerAddress: true,
    });
  });

  test('oferta sem produtos fica avulsa, com o valor da própria oferta', () => {
    const form = formFromOffer({ ...offer, products: [], funnel: [] } as Offer);
    expect(form.products).toEqual([]);
    expect(form.amountCents).toBe(4990);
    expect(offerPayload(form)).toMatchObject({
      products: [],
      amountCents: 4990,
    });
  });

  test('data de validade usa o dia local', () => {
    expect(toDateInput(null)).toBe('');
    expect(toDateInput('lixo')).toBe('');
    const local = new Date(2026, 11, 31, 23, 59, 59).toISOString();
    expect(toDateInput(local)).toBe('2026-12-31');
  });
});

describe('renewalModeOf', () => {
  test('deriva o modo de renovação dos meios aceitos', () => {
    const rec = formFromPreset('CARD_SUBSCRIPTION');
    expect(renewalModeOf(rec)).toBe('AUTO_CHARGE');
    expect(renewalModeOf({ ...rec, methods: ['PIX'] })).toBe('MANUAL_PAY');
    expect(renewalModeOf({ ...rec, methods: ['PIX', 'CREDIT_CARD'] })).toBe(
      'AUTO_CHARGE',
    );
    expect(renewalModeOf({ ...rec, renewalMode: 'NONE' })).toBe('NONE');
  });
});
