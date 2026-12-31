import { expect, test } from 'bun:test';
import { availableBalance, exportAvailableBalance } from './wallet-display';

test('available balance subtracts pending withdrawals and never goes negative', () => {
  expect(availableBalance(500, 150)).toBe(350);
  expect(availableBalance(500, 0)).toBe(500);
  expect(availableBalance(100, 150)).toBe(0);
});

test('export balance is the available amount while unavailable wallets stay null', () => {
  expect(exportAvailableBalance(500, 150)).toBe(350);
  expect(exportAvailableBalance(500, null)).toBe(500);
  expect(exportAvailableBalance(null, null)).toBeNull();
});
