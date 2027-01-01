import { expect, test } from 'bun:test';
import { resolveAffiliateCode } from './affiliate-code';

const known = [
  { code: '7CLOQ2U4', offerId: 'a' },
  { code: 'dDTZ9wjj', offerId: 'a' },
  { code: 'DDTZ9WJJ', offerId: null },
  { code: 'abcDEF', offerId: 'b' },
  { code: 'ABCdef', offerId: 'b' },
];

test('a link keeps working when its letter case changes', () => {
  expect(resolveAffiliateCode('7ClOQ2U4', 'a', known)).toBe('7CLOQ2U4');
  expect(resolveAffiliateCode('7CLOQ2U4', 'a', known)).toBe('7CLOQ2U4');
});

test('the exact code wins, then the one of the offer', () => {
  expect(resolveAffiliateCode('DDTZ9WJJ', 'a', known)).toBe('DDTZ9WJJ');
  expect(resolveAffiliateCode('ddtz9wjj', 'a', known)).toBe('dDTZ9wjj');
  expect(resolveAffiliateCode('ddtz9wjj', 'b', known)).toBe('DDTZ9WJJ');
});

test('another offer, an ambiguous or an unknown code resolve nothing', () => {
  expect(resolveAffiliateCode('7cloq2u4', 'b', known)).toBe('7cloq2u4');
  expect(resolveAffiliateCode('abcdef', 'b', known)).toBe('abcdef');
  expect(resolveAffiliateCode('nada', 'a', known)).toBe('nada');
});
