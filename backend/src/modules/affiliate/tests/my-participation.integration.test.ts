import { expect } from 'bun:test';
import { fixture, run } from './affiliate-fixture.test';

run('participant reads only the own shares and link code', async () => {
  const f = await fixture();
  await f.savePlatform({
    defaultPercentageBps: 1000,
    linkBaseUrls: ['https://loja.test/'],
    affiliates: [{ email: f.aff1.email, percentageBps: null }],
  });
  await f.saveOffer({
    affiliates: [
      { email: f.aff1.email, percentageBps: 2000 },
      { email: f.aff2.email, percentageBps: 500 },
    ],
  });
  const mine = await f.service.mine(f.aff1.id, 'plataformas', f.platform.id);
  expect(mine.data.code).toBe(await f.codeOf(f.aff1.id));
  expect(mine.data.linkBaseUrls).toEqual(['https://loja.test/']);
  expect(mine.data.shares).toMatchObject([
    { product: 'plataformas', affiliateBps: 1000, coproducerBps: null },
    { product: 'ofertas', affiliateBps: 2000, offerCode: f.offer.code },
  ]);
  expect(JSON.stringify(mine)).not.toContain(f.aff2.id);
  expect(JSON.stringify(mine)).not.toContain('@local.test');

  expect(mine.data.shares.map((share) => share.affiliateCode)).toEqual([
    await f.codeOf(f.aff1.id),
    await f.codeOf(f.aff1.id, f.offer.id),
  ]);

  // Listed only on the offer: no platform code, but the offer link is still there.
  const fromPlatform = await f.service.mine(
    f.aff2.id,
    'plataformas',
    f.platform.id,
  );
  expect(fromPlatform.data.code).toBeNull();
  expect(await f.codeOf(f.aff2.id)).toBeUndefined();
  expect(fromPlatform.data.shares).toMatchObject([
    {
      product: 'ofertas',
      affiliateCode: await f.codeOf(f.aff2.id, f.offer.id),
    },
  ]);

  const offerOnly = await f.service.mine(f.aff2.id, 'ofertas', f.offer.id);
  expect(offerOnly.data.shares).toMatchObject([
    { product: 'ofertas', affiliateBps: 500 },
  ]);
  await expect(
    f.service.mine(f.outsider.id, 'plataformas', f.platform.id),
  ).rejects.toThrow();
  await expect(
    f.service.mine(f.owner.id, 'ofertas', f.offer.id),
  ).rejects.toThrow();
});

run(
  'coproducer who is also affiliate sees what the own link pays',
  async () => {
    const f = await fixture();
    await f.copro.save(f.owner.id, 'plataformas', f.platform.id, {
      version: 0,
      basis: 'NET',
      participants: [{ email: f.aff1.email, percentageBps: 3000 }],
    });
    await f.savePlatform({
      defaultPercentageBps: 1000,
      affiliates: [{ email: f.aff1.email, percentageBps: null }],
    });
    const mine = await f.service.mine(f.aff1.id, 'plataformas', f.platform.id);
    expect(mine.data.shares).toMatchObject([
      { coproducerBps: 3000, affiliateBps: 1000, paidOnOwnLink: 'coproducer' },
    ]);
  },
);
