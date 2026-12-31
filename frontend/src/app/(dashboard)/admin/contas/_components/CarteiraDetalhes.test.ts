import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CarteiraDetalhes, type CarteiraUser } from './CarteiraDetalhes';

const render = (user: CarteiraUser) =>
  renderToStaticMarkup(
    createElement(CarteiraDetalhes, { user, platformName: (tag) => tag }),
  ).replace(/\u00a0/g, ' ');

test('shows available balance net of pending withdrawals in totals and per platform', () => {
  const html = render({
    name: 'Maria',
    platformEntries: [{ id: 'p1', platform: 'renovada' }],
    balance: 500,
    lockedBalance: 150,
    balanceAttribution: [
      {
        platformTag: 'renovada',
        balanceCents: 50000,
        pendingWithdrawalsGrossCents: 15000,
      },
      {
        platformTag: 'ebook',
        balanceCents: 20000,
        pendingWithdrawalsGrossCents: 0,
      },
    ],
  });

  // Disponível total (500 − 150) e por plataforma (500 − 150), nunca o saldo bruto.
  expect(html.match(/R\$ 350,00/g)).toHaveLength(2);
  expect(html).not.toContain('R$ 500,00');
  expect(html.match(/R\$ 150,00/g)).toHaveLength(2);
  expect(html).toContain('R$ 200,00');
});

test('available balance never goes negative when locked exceeds balance', () => {
  const html = render({ name: 'João', balance: 100, lockedBalance: 150 });

  expect(html.match(/R\$ 0,00/g)).toHaveLength(1);
  expect(html).not.toContain('R$ 100,00');
});
