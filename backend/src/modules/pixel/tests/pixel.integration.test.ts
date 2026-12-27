import { expect } from 'bun:test';
import { PixelService } from '../pixel.service';
import { personRef } from '../pixel';
import { fixture, run } from '../../affiliate/tests/affiliate-fixture.test';

process.env.PLATFORM_CONFIG_ENCRYPTION_KEY ??= 'ab'.repeat(32);
const TOKEN = 'EAABsbCS1iHgBO0123456789abcdefWXYZ';
const input = (over: Record<string, unknown> = {}) => ({
  version: 0,
  pixelId: '123456789012345',
  capiToken: TOKEN,
  ...over,
});

async function setup() {
  const f = await fixture();
  const person = () =>
    f.prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@local.test`,
        name: 'Coprodutor',
        password: 'test',
        role: 'USER',
        clientStatus: 'APPROVED',
      },
    });
  const [co1, co2] = await Promise.all([person(), person()]);
  const pixels = new PixelService(f.prisma as never);
  await f.savePlatform({
    defaultPercentageBps: 500,
    affiliates: [{ email: f.aff1.email, percentageBps: null }],
  });
  await f.saveOffer({
    affiliates: [{ email: f.aff2.email, percentageBps: 300 }],
  });
  await f.copro.save(f.owner.id, 'plataformas', f.platform.id, {
    basis: 'NET',
    version: 0,
    participants: [{ email: co1.email, percentageBps: 500 }],
  });
  return { ...f, pixels, co1, co2 };
}

run(
  'pixel: validation, encrypted token never read back, optimistic version, permissions, removal',
  async () => {
    const f = await setup();
    const { pixels, platform, owner, admin, outsider, prisma } = f;
    const empty = await pixels.getPlatform(owner.id, platform.id);
    expect(empty.data).toMatchObject({ version: 0, configured: false });
    await expect(
      pixels.savePlatform(owner.id, platform.id, input({ capiToken: '' })),
    ).rejects.toThrow('token');
    await expect(
      pixels.savePlatform(owner.id, platform.id, input({ pixelId: '12ab' })),
    ).rejects.toThrow('ID do pixel');
    const saved = await pixels.savePlatform(owner.id, platform.id, input());
    expect(saved.data).toMatchObject({
      version: 1,
      pixelId: '123456789012345',
      configured: true,
      tokenHint: '••••WXYZ',
    });
    expect(JSON.stringify(saved)).not.toContain(TOKEN);
    expect(
      JSON.stringify(await pixels.getPlatform(owner.id, platform.id)),
    ).not.toContain(TOKEN);
    const row = await prisma.pixelConfig.findUniqueOrThrow({
      where: { scopeKey: `platform:${platform.id}` },
    });
    expect(row.tokenCipher).not.toContain(TOKEN);
    expect(row.isActive).toBe(true);
    await expect(
      pixels.savePlatform(owner.id, platform.id, input()),
    ).rejects.toThrow('outra sessão');
    const kept = await pixels.savePlatform(
      owner.id,
      platform.id,
      input({ version: 1, capiToken: '', pixelId: '99999' }),
    );
    expect(kept.data).toMatchObject({ version: 2, tokenHint: '••••WXYZ' });
    const swapped = await pixels.savePlatform(
      admin.id,
      platform.id,
      input({ version: 2, capiToken: 'EAAB-novo-token-0000' }),
    );
    expect(swapped.data.tokenHint).toBe('••••0000');
    // outsiders, affiliates and coproducers cannot edit the platform's pixel
    for (const who of [outsider, f.aff1, f.co1]) {
      await expect(
        pixels.savePlatform(who.id, platform.id, input({ version: 3 })),
      ).rejects.toThrow('restritos');
      await expect(pixels.getPlatform(who.id, platform.id)).rejects.toThrow(
        'restritos',
      );
    }
    // removal: stale version conflicts, then the pixel and token are gone, audit keeps a token-free trail
    await expect(
      pixels.removePlatform(owner.id, platform.id, 2),
    ).rejects.toThrow('outra sessão');
    await expect(
      pixels.removePlatform(outsider.id, platform.id, 3),
    ).rejects.toThrow('restritos');
    expect(
      (await pixels.removePlatform(owner.id, platform.id, 3)).data,
    ).toMatchObject({ configured: false, version: 0 });
    expect(
      await prisma.pixelConfig.findUnique({
        where: { scopeKey: `platform:${platform.id}` },
      }),
    ).toBeNull();
    await expect(
      pixels.removePlatform(owner.id, platform.id, 3),
    ).rejects.toThrow('não configurado');
    // recreating continues the history instead of reusing a revision
    expect(
      (await pixels.savePlatform(owner.id, platform.id, input())).data.version,
    ).toBe(5);
    const revisions = await prisma.pixelConfigRevision.findMany({
      where: { scopeKey: `platform:${platform.id}` },
      orderBy: { version: 'asc' },
    });
    expect(
      revisions.map((r) => [r.version, r.actorId, r.tokenChanged, r.removed]),
    ).toEqual([
      [1, owner.id, true, false],
      [2, owner.id, false, false],
      [3, admin.id, true, false],
      [4, owner.id, true, true],
      [5, owner.id, true, false],
    ]);
    expect(JSON.stringify(revisions)).not.toContain('EAAB');
  },
);

run(
  'pixel: offer scope (owner, platform owner, admin), standalone offer, no edit of others',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, admin, outsider, aff1, co1 } = f;
    expect(
      (await pixels.saveOffer(owner.id, offer.id, input({ pixelId: '22222' })))
        .data.version,
    ).toBe(1);
    for (const who of [outsider, aff1, co1])
      await expect(
        pixels.saveOffer(who.id, offer.id, input({ version: 1 })),
      ).rejects.toThrow('restritos');
    expect((await pixels.getOffer(admin.id, offer.id)).data.pixelId).toBe(
      '22222',
    );
    // the platform owner edits any offer of the platform, even one owned by someone else
    const other = await f.prisma.offer.create({
      data: {
        ownerUserId: outsider.id,
        createdByUserId: outsider.id,
        code: crypto
          .randomUUID()
          .replaceAll('-', '')
          .slice(0, 12)
          .toUpperCase(),
        name: 'Oferta de outro dono',
        amountCents: 10000,
        acceptedMethods: ['PIX'],
        platformTag: platform.tag,
      } as never,
    });
    expect(
      (await pixels.saveOffer(owner.id, other.id, input({ pixelId: '66666' })))
        .data.pixelId,
    ).toBe('66666');
    expect((await pixels.getOffer(outsider.id, other.id)).data.pixelId).toBe(
      '66666',
    );
    // another approved platform owner is not the owner of this platform
    const rival = await f.prisma.platform.create({
      data: {
        tag: `RIV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        name: 'Rival',
        ownerUserId: outsider.id,
      },
    });
    await expect(pixels.getOffer(outsider.id, offer.id)).rejects.toThrow(
      'restritos',
    );
    expect(rival.id).not.toBe(platform.id);
    // standalone offer (no active platform) takes a pixel, for its owner and admin only
    const standalone = await f.prisma.offer.create({
      data: {
        ownerUserId: outsider.id,
        createdByUserId: outsider.id,
        code: crypto
          .randomUUID()
          .replaceAll('-', '')
          .slice(0, 12)
          .toUpperCase(),
        name: 'Avulsa',
        amountCents: 10000,
        acceptedMethods: ['PIX'],
        platformTag: null,
      } as never,
    });
    expect(
      (await pixels.saveOffer(outsider.id, standalone.id, input())).data
        .version,
    ).toBe(1);
    await expect(
      pixels.saveOffer(owner.id, standalone.id, input({ version: 1 })),
    ).rejects.toThrow('restritos');
    expect(
      (await pixels.removeOffer(admin.id, standalone.id, 1)).data.configured,
    ).toBe(false);
    // the integrator never sees a standalone offer
    await pixels.saveOffer(outsider.id, standalone.id, input());
    expect(
      (await pixels.applicable(platform.id, undefined, standalone.id)).pixels,
    ).toHaveLength(0);
  },
);

run(
  'pixel: affiliate and coproducer edit only their own, by platform and by offer',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, admin, outsider, aff1, aff2, co1 } =
      f;
    // owner/admin cannot edit anyone else's pixel: no such operation exists
    expect('listAffiliates' in pixels).toBe(false);
    expect('saveAffiliate' in pixels).toBe(false);
    const code1 = await f.codeOf(aff1.id);

    // roles per platform: aff1 and co1 are listed on the platform; aff2 only through the offer
    const mine1 = await pixels.mine(aff1.id);
    expect(mine1.data.platforms).toHaveLength(1);
    expect(mine1.data.platforms[0]).toMatchObject({
      platformId: platform.id,
      coproducer: null,
      affiliate: { code: code1 },
    });
    expect((await pixels.mine(co1.id)).data.platforms[0]).toMatchObject({
      affiliate: null,
      coproducer: { pixel: { configured: false } },
    });
    expect((await pixels.mine(aff2.id)).data.platforms).toHaveLength(1);
    expect((await pixels.mine(f.buyer.id)).data.platforms).toHaveLength(0);
    expect((await pixels.mine(owner.id)).data.platforms).toHaveLength(0);
    expect((await pixels.mineOn(co1.id, platform.id)).data.platformId).toBe(
      platform.id,
    );
    await expect(pixels.mineOn(f.buyer.id, platform.id)).rejects.toThrow(
      'não participa',
    );

    const own = { platformId: platform.id };
    const a1 = await pixels.saveMine(
      aff1.id,
      'affiliate',
      own,
      input({ pixelId: '55555', capiToken: 'EAAB-afiliado-5555' }),
    );
    expect(a1.data).toMatchObject({ version: 1, pixelId: '55555' });
    const c1 = await pixels.saveMine(
      co1.id,
      'coproducer',
      own,
      input({ pixelId: '88888', capiToken: 'EAAB-coprodutor-8888' }),
    );
    expect(JSON.stringify(c1)).not.toContain('EAAB');
    // wrong role, non-participants and owners are refused
    await expect(
      pixels.saveMine(aff1.id, 'coproducer', own, input()),
    ).rejects.toThrow('coprodutor');
    await expect(pixels.getMine(co1.id, 'affiliate', own)).rejects.toThrow(
      'afiliado',
    );
    await expect(pixels.getMine(f.buyer.id, 'affiliate', own)).rejects.toThrow(
      'afiliado',
    );
    await expect(pixels.getMine(owner.id, 'coproducer', own)).rejects.toThrow(
      'coprodutor',
    );
    await expect(pixels.getMine(admin.id, 'affiliate', own)).rejects.toThrow(
      'afiliado',
    );
    // the owner never reads the participant's pixel or token
    expect(
      JSON.stringify(await pixels.getPlatform(owner.id, platform.id)),
    ).not.toContain('88888');

    // offer level: only whoever is on the offer's own list (aff2 as affiliate), not inherited participation
    const oAff = { offerId: offer.id };
    expect((await pixels.mineOnOffer(aff2.id, offer.id)).data).toMatchObject({
      affiliate: { pixel: { configured: false } },
      coproducer: null,
    });
    await expect(pixels.mineOnOffer(aff1.id, offer.id)).rejects.toThrow(
      'não participa',
    );
    await expect(
      pixels.saveMine(aff1.id, 'affiliate', oAff, input()),
    ).rejects.toThrow('afiliado');
    await expect(
      pixels.saveMine(co1.id, 'coproducer', oAff, input()),
    ).rejects.toThrow('coprodutor');
    const o2 = await pixels.saveMine(
      aff2.id,
      'affiliate',
      oAff,
      input({ pixelId: '44444', capiToken: 'EAAB-afiliado-4444' }),
    );
    expect(o2.data.version).toBe(1);
    expect(
      (await pixels.removeMine(aff2.id, 'affiliate', oAff, 1)).data.configured,
    ).toBe(false);
    await expect(
      pixels.removeMine(aff1.id, 'affiliate', own, 9),
    ).rejects.toThrow('outra sessão');
    expect(
      (await pixels.removeMine(aff1.id, 'affiliate', own, 1)).data.configured,
    ).toBe(false);
    expect(outsider.id).toBeTruthy();
  },
);

run(
  'pixel: server-to-server returns only the winning level, active, no repeated pixelId, person-level offer override, never errors',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, aff1, aff2, co1, co2 } = f;
    const code1 = await f.codeOf(aff1.id);
    const code2 = await f.codeOf(aff2.id);
    const own = { platformId: platform.id };
    await pixels.savePlatform(
      owner.id,
      platform.id,
      input({ pixelId: '11111', capiToken: 'EAAB-plataforma-1111' }),
    );
    await pixels.saveOffer(
      owner.id,
      offer.id,
      input({ pixelId: '22222', capiToken: 'EAAB-oferta-2222' }),
    );
    await pixels.saveMine(
      aff1.id,
      'affiliate',
      own,
      input({ pixelId: '33333', capiToken: 'EAAB-afiliado-3333' }),
    );
    await pixels.saveMine(
      co1.id,
      'coproducer',
      own,
      input({ pixelId: '88888', capiToken: 'EAAB-coprodutor-8888' }),
    );

    const coproducer = {
      level: 'coproducer',
      pixelId: '88888',
      capiToken: 'EAAB-coprodutor-8888',
    };
    const served = async (aff?: string, off?: string) =>
      (await pixels.applicable(platform.id, aff, off)).pixels as unknown[];
    expect(await served(code1, offer.id)).toEqual([
      { level: 'affiliate', pixelId: '33333', capiToken: 'EAAB-afiliado-3333' },
    ]);
    expect(await served(undefined, offer.id)).toEqual([
      { level: 'offer', pixelId: '22222', capiToken: 'EAAB-oferta-2222' },
      coproducer,
    ]);
    expect(await served()).toEqual([
      {
        level: 'platform',
        pixelId: '11111',
        capiToken: 'EAAB-plataforma-1111',
      },
      coproducer,
    ]);
    // without an offer: platform coproducers, no offer level
    expect(
      (await pixels.applicable(platform.id, undefined, undefined)).pixels.map(
        (p) => p.level,
      ),
    ).toEqual(['platform', 'coproducer']);
    for (const [aff, off] of [
      ['inexistente', 'nao-existe'],
      ['!!', '??'],
      [code2, undefined],
    ] as const)
      expect(
        (await pixels.applicable(platform.id, aff, off)).pixels.map(
          (p) => p.level,
        ),
      ).toEqual(['platform', 'coproducer']);
    expect(
      (await pixels.applicable(platform.id, undefined, 'a'.repeat(64))).pixels,
    ).toHaveLength(2);

    // the offer's own agreement replaces the platform's: co2 serves, co1 does not
    await f.copro.save(owner.id, 'ofertas', offer.id, {
      basis: 'NET',
      version: 0,
      participants: [{ email: co2.email, percentageBps: 300 }],
    });
    await pixels.saveMine(
      co2.id,
      'coproducer',
      { offerId: offer.id },
      input({ pixelId: '99999', capiToken: 'EAAB-coprodutor-9999' }),
    );
    expect(
      (await pixels.applicable(platform.id, undefined, offer.id)).pixels.map(
        (p) => [p.level, p.pixelId],
      ),
    ).toEqual([
      ['offer', '22222'],
      ['coproducer', '99999'],
    ]);
    // a person's pixel on the offer replaces their platform pixel (aff2 is on the offer's list)
    await pixels.saveMine(
      aff2.id,
      'affiliate',
      own,
      input({ pixelId: '77777', capiToken: 'EAAB-afiliado-7777' }),
    );
    await pixels.saveMine(
      aff2.id,
      'affiliate',
      { offerId: offer.id },
      input({ pixelId: '76543', capiToken: 'EAAB-afiliado-6543' }),
    );
    const viaOffer = await pixels.applicable(platform.id, code2, offer.id);
    expect(viaOffer.pixels.find((p) => p.level === 'affiliate')).toEqual({
      level: 'affiliate',
      pixelId: '76543',
      capiToken: 'EAAB-afiliado-6543',
    });
    expect(
      (await pixels.applicable(platform.id, code2, undefined)).pixels.find(
        (p) => p.level === 'affiliate',
      )?.pixelId,
    ).toBe('77777');

    // an affiliate that shares the platform's pixelId still wins over the offer
    await pixels.saveMine(
      aff1.id,
      'affiliate',
      own,
      input({ version: 1, pixelId: '11111', capiToken: '' }),
    );
    expect(
      (await pixels.applicable(platform.id, code1, offer.id)).pixels.map(
        (p) => [p.level, p.pixelId],
      ),
    ).toEqual([['affiliate', '11111']]);
    // a removed pixel stops being served; a person removed from every list stops contributing
    await pixels.removeOffer(owner.id, offer.id, 1);
    await f.savePlatform({ defaultPercentageBps: 500, affiliates: [] }, 1);
    expect(
      (await pixels.applicable(platform.id, code1, offer.id)).pixels.map(
        (p) => p.pixelId,
      ),
    ).toEqual(['11111', '99999']);
  },
);

run(
  'pixel: listing of offers where the person participates is read-only, minimal and not inherited',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, admin, outsider, aff1, aff2, co1 } =
      f;
    const co2 = f.co2;
    const mine = async (id: string) =>
      (await pixels.mineOffers(id)).data.offers;
    // listed on the offer's own affiliate list
    expect(await mine(aff2.id)).toEqual([
      { offerId: offer.id, name: offer.name, roles: ['affiliate'] },
    ]);
    // platform-level participation is inherited, so it creates no offer entry
    expect(await mine(aff1.id)).toEqual([]);
    expect(await mine(co1.id)).toEqual([]);
    // owner, admin and strangers see nothing
    for (const who of [owner, admin, outsider])
      expect(await mine(who.id)).toEqual([]);
    // coproducer present only in the offer's own agreement (not on the platform's)
    expect(await mine(co2.id)).toEqual([]);
    await f.copro.save(owner.id, 'ofertas', offer.id, {
      basis: 'NET',
      version: 0,
      participants: [
        { email: co2.email, percentageBps: 300 },
        { email: aff2.email, percentageBps: 200 },
      ],
    });
    expect(await mine(co2.id)).toEqual([
      { offerId: offer.id, name: offer.name, roles: ['coproducer'] },
    ]);
    expect(await mine(aff2.id)).toEqual([
      {
        offerId: offer.id,
        name: offer.name,
        roles: ['affiliate', 'coproducer'],
      },
    ]);
    // nothing about third parties leaks
    const serialized = JSON.stringify(await pixels.mineOffers(co2.id));
    for (const secret of [co1.email, aff2.email, owner.email, 'percentage'])
      expect(serialized).not.toContain(secret);
    // an inactive platform hides the offer, like the participant scope
    await f.prisma.platform.update({
      where: { id: platform.id },
      data: { isActive: false },
    });
    expect(await mine(co2.id)).toEqual([]);
  },
);

run(
  'pixel: owner/admin list and edit the pixel of each listed person, never read the token, only listed people',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, admin, outsider, aff1, aff2, co1 } =
      f;
    const plat = { platformId: platform.id };
    const off = { offerId: offer.id };
    const refOf = (u: { email: string }) => personRef(u.email);

    // listing: one entry per person and role, no e-mail, no user id, no token
    const listed = await pixels.listPeople(owner.id, plat);
    expect(listed.data.people).toEqual([
      expect.objectContaining({
        ref: refOf(aff1),
        role: 'affiliate',
        configured: false,
        pixelId: null,
      }),
      expect.objectContaining({
        ref: refOf(co1),
        role: 'coproducer',
        configured: false,
      }),
    ]);
    const text = JSON.stringify(listed);
    for (const secret of [aff1.email, co1.email, aff1.id, co1.id])
      expect(text).not.toContain(secret);

    // owner and admin configure; the revision records who changed, without the token
    const saved = await pixels.savePerson(
      owner.id,
      plat,
      'affiliate',
      refOf(aff1),
      input({ pixelId: '31313', capiToken: 'EAAB-dono-aff-1111' }),
    );
    expect(saved.data).toMatchObject({
      version: 1,
      pixelId: '31313',
      tokenHint: '••••1111',
    });
    expect(JSON.stringify(saved)).not.toContain('EAAB');
    const read = await pixels.getPerson(
      admin.id,
      plat,
      'affiliate',
      refOf(aff1),
    );
    expect(read.data).toMatchObject({
      configured: true,
      tokenHint: '••••1111',
    });
    expect(JSON.stringify(read)).not.toContain('EAAB-dono');
    const after = await pixels.listPeople(admin.id, plat);
    expect(after.data.people[0]).toMatchObject({
      configured: true,
      pixelId: '31313',
      tokenHint: '••••1111',
    });
    // same row as the participant's own path: the optimistic version covers the conflict
    const own = await pixels.getMine(aff1.id, 'affiliate', plat);
    expect(own.data).toMatchObject({ version: 1, pixelId: '31313' });
    await expect(
      pixels.savePerson(
        admin.id,
        plat,
        'affiliate',
        refOf(aff1),
        input({ version: 0, pixelId: '42424' }),
      ),
    ).rejects.toThrow('outra sessão');
    await pixels.saveMine(
      aff1.id,
      'affiliate',
      plat,
      input({ version: 1, pixelId: '31314', capiToken: '' }),
    );
    const kept = await pixels.savePerson(
      admin.id,
      plat,
      'affiliate',
      refOf(aff1),
      input({ version: 2, pixelId: '31315', capiToken: '' }),
    );
    expect(kept.data).toMatchObject({ version: 3, tokenHint: '••••1111' });
    const revisions = await f.prisma.pixelConfigRevision.findMany({
      where: { scopeKey: `affiliate:${platform.id}:${aff1.id}` },
      orderBy: { version: 'asc' },
    });
    expect(
      revisions.map((r) => [r.version, r.actorId, r.tokenChanged]),
    ).toEqual([
      [1, owner.id, true],
      [2, aff1.id, false],
      [3, admin.id, false],
    ]);
    expect(JSON.stringify(revisions)).not.toContain('EAAB');

    // coproducer, and removal with the version seen
    await pixels.savePerson(
      owner.id,
      plat,
      'coproducer',
      refOf(co1),
      input({ pixelId: '51515', capiToken: 'EAAB-dono-co-2222' }),
    );
    await expect(
      pixels.removePerson(owner.id, plat, 'coproducer', refOf(co1), 9),
    ).rejects.toThrow('outra sessão');
    expect(
      (await pixels.removePerson(owner.id, plat, 'coproducer', refOf(co1), 1))
        .data.configured,
    ).toBe(false);
    await expect(
      pixels.removePerson(owner.id, plat, 'coproducer', refOf(co1), 1),
    ).rejects.toThrow('não configurado');

    // only people listed in that level and role; wrong role, strangers and bad refs are 404
    await expect(
      pixels.getPerson(owner.id, plat, 'coproducer', refOf(aff1)),
    ).rejects.toThrow('não consta');
    await expect(
      pixels.savePerson(owner.id, plat, 'affiliate', refOf(outsider), input()),
    ).rejects.toThrow('não consta');
    await expect(
      pixels.getPerson(owner.id, plat, 'affiliate', 'x'),
    ).rejects.toThrow('não consta');
    // aff2 is listed only on the offer, so the platform list does not include them
    await expect(
      pixels.getPerson(owner.id, plat, 'affiliate', refOf(aff2)),
    ).rejects.toThrow('não consta');

    // permissions: participants, strangers and other platform owners are refused
    for (const who of [aff1, co1, outsider, f.buyer])
      await expect(pixels.listPeople(who.id, plat)).rejects.toThrow(
        'restritos',
      );
    await expect(
      pixels.savePerson(aff1.id, plat, 'affiliate', refOf(aff1), input()),
    ).rejects.toThrow('restritos');

    // offer level: its own list only, independent keys from the platform ones
    const offerList = await pixels.listPeople(owner.id, off);
    expect(offerList.data.people).toEqual([
      expect.objectContaining({ ref: refOf(aff2), role: 'affiliate' }),
    ]);
    await pixels.savePerson(
      owner.id,
      off,
      'affiliate',
      refOf(aff2),
      input({ pixelId: '62626', capiToken: 'EAAB-oferta-aff-3333' }),
    );
    expect(
      await f.prisma.pixelConfig.findUnique({
        where: { scopeKey: `affiliate-offer:${offer.id}:${aff2.id}` },
      }),
    ).toMatchObject({ pixelId: '62626', actorId: owner.id });
    expect(
      (await pixels.listPeople(admin.id, plat)).data.people.some(
        (p) => p.ref === refOf(aff2),
      ),
    ).toBe(false);
    await expect(
      pixels.getPerson(owner.id, off, 'affiliate', refOf(aff1)),
    ).rejects.toThrow('não consta');
    // coproduction of the offer counts only when it is its own (OWN) agreement
    await f.copro.save(owner.id, 'ofertas', offer.id, {
      basis: 'NET',
      version: 0,
      participants: [{ email: f.co2.email, percentageBps: 300 }],
    });
    expect(
      (await pixels.listPeople(owner.id, off)).data.people.map((p) => p.role),
    ).toEqual(['affiliate', 'coproducer']);
    expect(
      (
        await pixels.savePerson(
          owner.id,
          off,
          'coproducer',
          refOf(f.co2),
          input({ pixelId: '73737', capiToken: 'EAAB-oferta-co-4444' }),
        )
      ).data.version,
    ).toBe(1);

    // the offer owner manages the offer only; a platform owner of another platform is refused
    const other = await f.prisma.offer.create({
      data: {
        ownerUserId: outsider.id,
        createdByUserId: outsider.id,
        code: crypto
          .randomUUID()
          .replaceAll('-', '')
          .slice(0, 12)
          .toUpperCase(),
        name: 'Oferta de outro dono',
        amountCents: 10000,
        acceptedMethods: ['PIX'],
        platformTag: platform.tag,
      } as never,
    });
    expect(
      (await pixels.listPeople(outsider.id, { offerId: other.id })).data.people,
    ).toEqual([]);
    await expect(pixels.listPeople(outsider.id, off)).rejects.toThrow(
      'restritos',
    );
    await expect(pixels.listPeople(outsider.id, plat)).rejects.toThrow(
      'restritos',
    );
    // the platform owner reaches any offer of the platform
    expect(
      (await pixels.listPeople(owner.id, { offerId: other.id })).data.people,
    ).toEqual([]);

    // standalone offer: nothing to manage
    const standalone = await f.prisma.offer.create({
      data: {
        ownerUserId: outsider.id,
        createdByUserId: outsider.id,
        code: crypto
          .randomUUID()
          .replaceAll('-', '')
          .slice(0, 12)
          .toUpperCase(),
        name: 'Avulsa',
        amountCents: 10000,
        acceptedMethods: ['PIX'],
        platformTag: null,
      } as never,
    });
    expect(
      (await pixels.listPeople(outsider.id, { offerId: standalone.id })).data
        .people,
    ).toEqual([]);
    await expect(
      pixels.savePerson(
        outsider.id,
        { offerId: standalone.id },
        'affiliate',
        refOf(aff1),
        input(),
      ),
    ).rejects.toThrow('avulsa');

    // what the owner configured is served to the integrator like the participant's own pixel
    const code1 = await f.codeOf(aff1.id);
    expect(
      (await pixels.applicable(platform.id, code1, undefined)).pixels.find(
        (p) => p.level === 'affiliate',
      ),
    ).toMatchObject({ pixelId: '31315', capiToken: 'EAAB-dono-aff-1111' });
  },
);
