import { expect, test } from 'bun:test';
import { allocateCents, allocateDebitCents } from './withdrawal-distribution';

const sum = (parts: { cents: number }[]) =>
  parts.reduce((total, part) => total + part.cents, 0);

test('splits proportionally to available balance and always sums to the gross', () => {
  const parts = allocateCents(10_001, [
    { id: 'A', availableCents: 89_586 },
    { id: 'B', availableCents: 1_923 },
    { id: 'C', availableCents: 1 },
  ]);
  expect(sum(parts)).toBe(10_001);
});

test('ignores empty and negative buckets', () => {
  const parts = allocateCents(500, [
    { id: 'A', availableCents: 0 },
    { id: 'B', availableCents: -300 },
    { id: 'C', availableCents: 100 },
  ]);
  expect(parts).toEqual([{ id: 'C', cents: 500 }]);
});

test('returns nothing when no bucket has balance', () => {
  expect(allocateCents(500, [{ id: 'A', availableCents: 0 }])).toEqual([]);
});

test('puts the rounding remainder on the largest bucket', () => {
  const parts = allocateCents(100, [
    { id: 'A', availableCents: 1 },
    { id: 'B', availableCents: 1 },
    { id: 'C', availableCents: 1 },
  ]);
  expect(sum(parts)).toBe(100);
  expect(parts.find((part) => part.id === 'A')?.cents).toBe(34);
});

test('a debit takes at most the platform balances and leaves the excess unattributed', () => {
  const buckets = [
    { id: 'A', availableCents: 42_300 },
    { id: '__NONE__', availableCents: -100 },
  ];
  expect(allocateDebitCents(30_000, buckets)).toEqual([
    { id: 'A', cents: 30_000 },
  ]);
  expect(allocateDebitCents(50_000, buckets)).toEqual([
    { id: 'A', cents: 42_300 },
    { id: '__NONE__', cents: 7_700 },
  ]);
});
