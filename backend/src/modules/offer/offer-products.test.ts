import { describe, expect, test } from 'bun:test';
import {
  funnelItemIssues,
  offerOriginalAmountCents,
  offerProductIssues,
  readProductFiles,
  sumAmountCents,
} from './offer-products';

describe('offerProductIssues', () => {
  test('exige ao menos um produto, com preço e produto/nome', () => {
    expect(offerProductIssues([])).toContain('Informe ao menos um produto');
    expect(offerProductIssues([], 4990)).toEqual([]);
    expect(offerProductIssues([], 0)).toHaveLength(1);
    expect(offerProductIssues([{ amountCents: 1000 }]).join('|')).toContain(
      'informe productId ou name',
    );
    expect(
      offerProductIssues([{ name: 'A', amountCents: -1 }]).join('|'),
    ).toContain('maior que zero');
    // Brinde: o item entra na oferta sem mudar o preço cobrado.
    expect(offerProductIssues([{ name: 'Brinde', amountCents: 0 }])).toEqual(
      [],
    );
    expect(offerProductIssues([{ name: 'A', amountCents: 1000 }])).toEqual([]);
  });

  test('o valor "de" precisa superar o preço do item', () => {
    const bad = offerProductIssues([
      { name: 'A', amountCents: 1000, originalAmountCents: 1000 },
    ]);
    expect(bad.join('|')).toContain('"de"');
    expect(
      offerProductIssues([
        { name: 'A', amountCents: 1000, originalAmountCents: 1500 },
      ]),
    ).toEqual([]);
  });

  test('rejeita o mesmo produto duas vezes na oferta', () => {
    expect(
      offerProductIssues([
        { productId: 'p1', amountCents: 1000 },
        { productId: 'p1', amountCents: 2000 },
      ]).join('|'),
    ).toContain('repetido');
  });
});

describe('funnelItemIssues', () => {
  const up = { productId: 'u', role: 'UPSELL' as const, amountCents: 500 };
  test('downsell exige upsell; cronômetro só em upsell/downsell', () => {
    expect(
      funnelItemIssues([
        { productId: 'd', role: 'DOWNSELL', amountCents: 300 },
      ]).join('|'),
    ).toContain('Downsell exige');
    expect(
      funnelItemIssues([
        {
          productId: 'b',
          role: 'BUMP',
          amountCents: 300,
          countdownSeconds: 60,
        },
      ]).join('|'),
    ).toContain('cronômetro');
    expect(
      funnelItemIssues([{ ...up, countdownSeconds: 10 }]).join('|'),
    ).toContain('countdownSeconds');
    expect(funnelItemIssues([{ ...up, countdownSeconds: 120 }])).toEqual([]);
  });

  test('não limita a quantidade de bumps nem repete produto, nem vende o do pedido', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({
      productId: `b${i}`,
      role: 'BUMP' as const,
      amountCents: 100,
    }));
    expect(funnelItemIssues(six)).toEqual([]);
    expect(funnelItemIssues([six[0], six[0]]).join('|')).toContain('repetido');
    expect(funnelItemIssues([six[0]], ['b0']).join('|')).toContain(
      'não pode ser vendido também no funil',
    );
  });
});

describe('preço da oferta', () => {
  test('soma dos itens e "de" agregado só quando supera o preço', () => {
    const items = [
      { amountCents: 1000, originalAmountCents: 1500 },
      { amountCents: 2000 },
    ];
    expect(sumAmountCents(items)).toBe(3000);
    expect(offerOriginalAmountCents(items)).toBe(3500);
    expect(offerOriginalAmountCents([{ amountCents: 1000 }])).toBeNull();
    expect(
      offerOriginalAmountCents([
        { amountCents: 1000, originalAmountCents: 900 },
      ]),
    ).toBeNull();
  });

  test('arquivos inválidos de um produto leem como lista vazia', () => {
    expect(readProductFiles('x')).toEqual([]);
    expect(readProductFiles(null)).toEqual([]);
  });
});
