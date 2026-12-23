import { expect, test } from 'bun:test';
import { affiliateNames, parseAffiliateCodes } from '../affiliate-names';
import { fixture, run } from './affiliate-fixture.test';

test('parseAffiliateCodes: repeatable and comma-separated, invalid dropped, deduplicated, max 100', () => {
  expect(parseAffiliateCodes(undefined)).toEqual([]);
  expect(parseAffiliateCodes('ABC,de,F_G-1')).toEqual(['ABC', 'F_G-1']);
  expect(parseAffiliateCodes(['ABC', 'ABC, XYZ', 'a b', {}])).toEqual([
    'ABC',
    'XYZ',
  ]);
  expect(parseAffiliateCodes('x'.repeat(41))).toEqual([]);
  const many = Array.from({ length: 150 }, (_, i) => `COD${i}`);
  expect(parseAffiliateCodes(many)).toHaveLength(100);
});

run(
  'affiliate names: only listed affiliates of that platform, names only',
  async () => {
    const f = await fixture();
    await f.prisma.user.update({
      where: { id: f.aff1.id },
      data: { name: 'Ana Platform' },
    });
    await f.prisma.user.update({
      where: { id: f.aff2.id },
      data: { name: 'Beto Offer' },
    });
    await f.savePlatform({
      affiliates: [{ email: f.aff1.email, percentageBps: 500 }],
    });
    await f.saveOffer({
      affiliates: [{ email: f.aff2.email, percentageBps: 300 }],
    });
    const [c1, c2] = [await f.codeOf(f.aff1.id), await f.codeOf(f.aff2.id)];
    const found = await affiliateNames(f.prisma, f.platform.id, [
      c1,
      c2,
      'NOPE123',
    ]);
    expect(found).toEqual(
      expect.arrayContaining([
        { code: c1, name: 'Ana Platform' },
        { code: c2, name: 'Beto Offer' },
      ]),
    );
    expect(found).toHaveLength(2);
    expect(Object.keys(found[0]!).sort()).toEqual(['code', 'name']);
    // another platform never resolves these codes
    const other = await fixture();
    expect(await affiliateNames(f.prisma, other.platform.id, [c1, c2])).toEqual(
      [],
    );
    // removed from the lists: no longer resolved
    await f.savePlatform({ affiliates: [] }, 1);
    await f.saveOffer({ affiliates: [] }, 1);
    expect(await affiliateNames(f.prisma, f.platform.id, [c1, c2])).toEqual([]);
    expect(await affiliateNames(f.prisma, f.platform.id, [])).toEqual([]);
  },
);
