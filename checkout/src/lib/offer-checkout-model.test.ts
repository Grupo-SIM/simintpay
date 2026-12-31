import { describe, expect, test } from 'bun:test';
import {
  availableMethods,
  boletoAddressBody,
  boletoPaymentNotice,
  chargeBody,
  formatBoletoDueDate,
  isDeclined,
  isRecurringOffer,
  mapBoletoResponse,
  offerItemsView,
  offerOriginalCents,
  orderTotalCents,
  type PublicOffer,
} from './offer-checkout-model';
import { maskCep } from './input-masks';

const offer: PublicOffer = {
  code: 'OF-1',
  name: 'Mentoria',
  description: null,
  amountCents: 9990,
  acceptedMethods: ['CREDIT_CARD', 'BOLETO', 'PIX'],
  maxInstallments: 3,
  renewalMode: 'NONE',
  intervalType: null,
  intervalCount: null,
};
const customer = {
  name: 'Ana',
  email: 'a@b.co',
  document: '12345678901',
  phone: '11999999999',
};

describe('offer checkout model', () => {
  test('lista PIX primeiro, boleto por último', () => {
    expect(availableMethods(offer)).toEqual(['pix', 'credit_card', 'boleto']);
    expect(
      availableMethods({ ...offer, acceptedMethods: ['PIX', 'DEBIT_CARD'] }),
    ).toEqual(['pix', 'debit_card']);
    expect(availableMethods({ ...offer, acceptedMethods: ['BOLETO'] })).toEqual(
      ['boleto'],
    );
  });

  test('detecta oferta recorrente', () => {
    expect(isRecurringOffer(offer)).toBe(false);
    expect(isRecurringOffer({ ...offer, renewalMode: 'AUTO_CHARGE' })).toBe(
      true,
    );
  });

  test('corpo PIX não leva cartão nem parcelas', () => {
    const body = chargeBody({ method: 'pix', customer, installments: 3 });
    expect(body).toMatchObject({ paymentMethod: 'pix', documentType: 'CPF' });
    expect('card' in body).toBe(false);
    expect('installments' in body).toBe(false);
  });

  test('débito força 1x e crédito mantém as parcelas', () => {
    const card = { token: 't' };
    expect(
      chargeBody({ method: 'debit_card', customer, installments: 3, card }),
    ).toMatchObject({ installments: 1, card });
    expect(
      chargeBody({ method: 'credit_card', customer, installments: 3, card }),
    ).toMatchObject({ installments: 3 });
  });

  test('CNPJ é detectado pelo tamanho do documento', () => {
    expect(
      chargeBody({
        method: 'pix',
        customer: { ...customer, document: '12345678000190' },
        installments: 1,
      }).documentType,
    ).toBe('CNPJ');
  });

  test('status recusados', () => {
    expect(isDeclined('failed')).toBe(true);
    expect(isDeclined('PAID')).toBe(false);
    expect(isDeclined(undefined)).toBe(false);
  });

  const address = {
    cep: '50000-000',
    rua: ' Rua A ',
    numero: ' 10 ',
    bairro: 'Centro',
    cidade: 'Recife',
    uf: 'pe',
    complemento: ' ap 2 ',
  };

  test('corpo do boleto leva o endereço normalizado e nada de cartão', () => {
    const body = chargeBody({
      method: 'boleto',
      customer,
      installments: 3,
      address,
    });
    expect(body).toMatchObject({
      paymentMethod: 'boleto',
      customerDocument: '12345678901',
      documentType: 'CPF',
      cep: '50000000',
      rua: 'Rua A',
      numero: '10',
      bairro: 'Centro',
      cidade: 'Recife',
      uf: 'PE',
      complemento: 'ap 2',
    });
    expect('card' in body).toBe(false);
    expect('installments' in body).toBe(false);
    expect(
      boletoAddressBody({ ...address, complemento: undefined }).complemento,
    ).toBe('');
  });

  test('resposta do boleto: link e/ou linha digitável; vencimento opcional', () => {
    expect(
      mapBoletoResponse({
        id: 'dom-1',
        boletoUrl: ' https://x/boleto.pdf ',
        boletoDigitableLine: '34191.79',
        boletoExpiresAt: '2026-12-10',
        amount: 105,
      }),
    ).toEqual({
      paymentId: 'dom-1',
      amount: 105,
      url: 'https://x/boleto.pdf',
      digitableLine: '34191.79',
      dueDate: '2026-12-10',
    });
    const noDue = mapBoletoResponse({
      transactionId: 'tx-1',
      boletoDigitableLine: '34191.79',
      boletoExpiresAt: null,
    });
    expect(noDue).toMatchObject({
      paymentId: 'tx-1',
      url: null,
      dueDate: null,
    });
    expect(mapBoletoResponse({ id: 'x' })).toBeNull();
    expect(
      mapBoletoResponse({ boletoUrl: '  ', boletoDigitableLine: '' }),
    ).toBeNull();
  });

  test('aviso e data de vencimento', () => {
    expect(formatBoletoDueDate('2026-12-10')).toBe('10/12/2026');
    expect(formatBoletoDueDate('2026-12-10T00:00:00.000Z')).toBe('10/12/2026');
    expect(formatBoletoDueDate(null)).toBeNull();
    expect(boletoPaymentNotice('2026-12-10')).toBe(
      'Pague até 10/12/2026 e você receberá a confirmação por e-mail.',
    );
    expect(boletoPaymentNotice(null)).toBe(
      'Pague o boleto e você receberá a confirmação por e-mail.',
    );
  });

  test('máscara de CEP', () => {
    expect(maskCep('50000')).toBe('50000');
    expect(maskCep('50000000')).toBe('50000-000');
    expect(maskCep('50.000-0009999')).toBe('50000-000');
  });
});

describe('products and bumps by product id', () => {
  const base = {
    code: 'OF-1',
    name: 'Kit',
    description: null,
    amountCents: 10000,
    acceptedMethods: ['PIX'],
    maxInstallments: 1,
    renewalMode: 'NONE' as const,
    intervalType: null,
    intervalCount: null,
    bumps: [
      {
        code: 'prod-a',
        role: 'BUMP' as const,
        name: 'A',
        description: null,
        amountCents: 1500,
      },
      {
        code: 'prod-b',
        role: 'BUMP' as const,
        name: 'B',
        description: null,
        amountCents: 700,
      },
      {
        code: 'prod-u',
        role: 'UPSELL' as const,
        name: 'U',
        description: null,
        amountCents: 900,
      },
    ],
  };

  test('total sums the offer with only the selected BUMP product ids', () => {
    expect(orderTotalCents(base, [])).toBe(10000);
    expect(orderTotalCents(base, ['prod-b'])).toBe(10700);
    expect(orderTotalCents(base, ['prod-a', 'prod-b', 'prod-u', 'x'])).toBe(
      12200,
    );
  });

  test('a combo with its own price is one line at the combo price, "de" as the sum of the books', () => {
    expect(
      offerItemsView({
        ...base,
        name: 'Combo',
        amountCents: 9000,
        products: [
          { code: 'a', name: 'A', description: null, amountCents: 6000 },
          {
            code: 'b',
            name: 'B',
            description: null,
            amountCents: 5000,
            originalAmountCents: 7000,
          },
        ],
      }),
    ).toEqual([
      { name: 'Combo', amountCents: 9000, originalAmountCents: 13000 },
    ]);
  });

  test('items view only appears with several products and hides non-discounts', () => {
    expect(
      offerItemsView({
        ...base,
        products: [
          { code: 'p', name: 'X', description: null, amountCents: 10000 },
        ],
      }),
    ).toEqual([]);
    expect(offerItemsView(base)).toEqual([]);
    const items = offerItemsView({
      ...base,
      products: [
        {
          code: 'p1',
          name: 'X',
          description: null,
          amountCents: 6000,
          originalAmountCents: 9000,
        },
        {
          code: 'p2',
          name: 'Y',
          description: null,
          amountCents: 4000,
          originalAmountCents: 4000,
        },
      ],
    });
    expect(items.map((i) => i.originalAmountCents)).toEqual([9000, null]);
  });

  test('aggregate "de" only when it exceeds the total', () => {
    expect(offerOriginalCents({ ...base, originalAmountCents: 15000 })).toBe(
      15000,
    );
    expect(
      offerOriginalCents({ ...base, originalAmountCents: 10000 }),
    ).toBeNull();
    expect(offerOriginalCents(base)).toBeNull();
  });

  test('charge body sends product ids in bumpCodes', () => {
    const body = chargeBody({
      method: 'pix',
      customer: {
        name: 'Ana',
        email: 'a@b.co',
        document: '12345678901',
        phone: '1',
      },
      installments: 1,
      bumpCodes: ['prod-a'],
    });
    expect(body.bumpCodes).toEqual(['prod-a']);
  });
});
