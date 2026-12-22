import { expect } from 'bun:test';
import { PixelService } from '../pixel.service';
import { fixture, run } from '../../affiliate/tests/affiliate-fixture.test';

process.env.PLATFORM_CONFIG_ENCRYPTION_KEY ??= 'ab'.repeat(32);
const TOKEN = 'EAABsbCS1iHgBO0123456789abcdefWXYZ';
const input = (over: Record<string, unknown> = {}) => ({
  version: 0,
  pixelId: '123456789012345',
  capiToken: TOKEN,
  isActive: true,
  ...over,
});

async function setup() {
  const f = await fixture();
  const pixels = new PixelService(f.prisma as never);
  await f.savePlatform({
    defaultPercentageBps: 500,
    affiliates: [{ email: f.aff1.email, percentageBps: null }],
  });
  await f.saveOffer({
    affiliates: [{ email: f.aff2.email, percentageBps: 300 }],
  });
  return { ...f, pixels };
}

run(
  'pixel: validation, encrypted token never read back, optimistic version, permissions',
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
    await expect(
      pixels.savePlatform(owner.id, platform.id, input({ pixelId: '1234' })),
    ).rejects.toThrow('ID do pixel');
    const saved = await pixels.savePlatform(owner.id, platform.id, input());
    expect(saved.data).toMatchObject({
      version: 1,
      pixelId: '123456789012345',
      configured: true,
      tokenHint: '••••WXYZ',
      isActive: true,
    });
    expect(JSON.stringify(saved)).not.toContain(TOKEN);
    expect(
      JSON.stringify(await pixels.getPlatform(owner.id, platform.id)),
    ).not.toContain(TOKEN);
    const row = await prisma.pixelConfig.findUniqueOrThrow({
      where: { scopeKey: `platform:${platform.id}` },
    });
    expect(row.tokenCipher).not.toContain(TOKEN);
    expect(row.tokenCipher.startsWith('v1:')).toBe(true);
    // stale version, blank token keeps the stored one, new token replaces it
    await expect(
      pixels.savePlatform(owner.id, platform.id, input()),
    ).rejects.toThrow('outra sessão');
    const kept = await pixels.savePlatform(
      owner.id,
      platform.id,
      input({ version: 1, capiToken: '', pixelId: '99999' }),
    );
    expect(kept.data).toMatchObject({
      version: 2,
      tokenHint: '••••WXYZ',
      pixelId: '99999',
    });
    const same = await prisma.pixelConfig.findUniqueOrThrow({
      where: { scopeKey: `platform:${platform.id}` },
    });
    expect(same.tokenCipher).toBe(row.tokenCipher);
    const swapped = await pixels.savePlatform(
      admin.id,
      platform.id,
      input({ version: 2, capiToken: 'EAAB-novo-token-0000' }),
    );
    expect(swapped.data.tokenHint).toBe('••••0000');
    // audit: who changed, never the token
    const revisions = await prisma.pixelConfigRevision.findMany({
      where: { scopeKey: `platform:${platform.id}` },
      orderBy: { version: 'asc' },
    });
    expect(
      revisions.map((r) => [r.version, r.actorId, r.tokenChanged]),
    ).toEqual([
      [1, owner.id, true],
      [2, owner.id, false],
      [3, admin.id, true],
    ]);
    expect(JSON.stringify(revisions)).not.toContain('EAAB');
    // outsiders and affiliates cannot edit the platform's pixel
    await expect(
      pixels.savePlatform(outsider.id, platform.id, input({ version: 3 })),
    ).rejects.toThrow('restritos');
    await expect(pixels.getPlatform(f.aff1.id, platform.id)).rejects.toThrow(
      'restritos',
    );
  },
);

run(
  'pixel: offer scope and affiliate scope (owner by code, affiliate on its own)',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, admin, outsider, aff1, aff2 } = f;
    expect(
      (await pixels.saveOffer(owner.id, offer.id, input({ pixelId: '22222' })))
        .data.version,
    ).toBe(1);
    await expect(
      pixels.saveOffer(outsider.id, offer.id, input()),
    ).rejects.toThrow('restritos');
    expect((await pixels.getOffer(admin.id, offer.id)).data.pixelId).toBe(
      '22222',
    );

    // the owner sees affiliates of the platform and of its offers, by code, without e-mail
    const list = await pixels.listAffiliates(owner.id, platform.id);
    expect(list.data.affiliates).toHaveLength(2);
    expect(JSON.stringify(list)).not.toContain('@');
    const code1 = await f.codeOf(aff1.id);
    const code2 = await f.codeOf(aff2.id);
    expect(
      list.data.affiliates.find((a) => a.code === code1)!.pixel.configured,
    ).toBe(false);
    await pixels.saveAffiliate(
      owner.id,
      platform.id,
      code1,
      input({ pixelId: '33333' }),
    );
    await pixels.saveAffiliate(
      admin.id,
      platform.id,
      code2,
      input({ pixelId: '44444' }),
    );
    await expect(
      pixels.saveAffiliate(owner.id, platform.id, 'XXXXXXXX', input()),
    ).rejects.toThrow('não encontrado');
    await expect(
      pixels.saveAffiliate(
        outsider.id,
        platform.id,
        code1,
        input({ version: 1 }),
      ),
    ).rejects.toThrow('restritos');
    const after = await pixels.listAffiliates(owner.id, platform.id);
    expect(
      after.data.affiliates.find((a) => a.code === code1)!.pixel,
    ).toMatchObject({ configured: true, pixelId: '33333' });

    // affiliate edits only their own, per platform where they are listed (also through an offer)
    const mine = await pixels.mine(aff1.id);
    expect(mine.data.platforms).toHaveLength(1);
    expect(mine.data.platforms[0]).toMatchObject({
      platformId: platform.id,
      code: code1,
    });
    expect((await pixels.mine(aff2.id)).data.platforms).toHaveLength(1);
    const own = await pixels.saveMine(
      aff1.id,
      platform.id,
      input({ version: 1, pixelId: '55555', capiToken: '' }),
    );
    expect(own.data).toMatchObject({ version: 2, pixelId: '55555' });
    await expect(pixels.getMine(f.buyer.id, platform.id)).rejects.toThrow(
      'não é afiliado',
    );
    await expect(pixels.getMine(owner.id, platform.id)).rejects.toThrow(
      'não é afiliado',
    );
    expect((await pixels.mine(f.buyer.id)).data.platforms).toHaveLength(0);
  },
);

run(
  'pixel: server-to-server union, active only, no repeated pixelId, never errors',
  async () => {
    const f = await setup();
    const { pixels, platform, offer, owner, aff1, aff2 } = f;
    const code1 = await f.codeOf(aff1.id);
    const code2 = await f.codeOf(aff2.id);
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
      platform.id,
      input({ pixelId: '33333', capiToken: 'EAAB-afiliado-3333' }),
    );

    const all = await pixels.applicable(platform.id, code1, offer.id);
    expect(all.pixels).toEqual([
      {
        level: 'platform',
        pixelId: '11111',
        capiToken: 'EAAB-plataforma-1111',
      },
      { level: 'offer', pixelId: '22222', capiToken: 'EAAB-oferta-2222' },
      { level: 'affiliate', pixelId: '33333', capiToken: 'EAAB-afiliado-3333' },
    ]);
    // without parameters or with unknown ones: only the platform's, no error
    for (const [aff, off] of [
      [undefined, undefined],
      ['inexistente', 'nao-existe'],
      ['!!', '??'],
      [code2, undefined],
    ] as const)
      expect(
        (await pixels.applicable(platform.id, aff, off)).pixels.map(
          (p) => p.level,
        ),
      ).toEqual(['platform']);
    // an offer of another platform contributes nothing
    expect(
      (await pixels.applicable(platform.id, undefined, 'a'.repeat(64))).pixels,
    ).toHaveLength(1);
    // same pixelId at two levels is sent once, by the most general level
    await pixels.saveMine(
      aff1.id,
      platform.id,
      input({ version: 1, pixelId: '11111', capiToken: '' }),
    );
    expect(
      (await pixels.applicable(platform.id, code1, offer.id)).pixels.map(
        (p) => p.pixelId,
      ),
    ).toEqual(['11111', '22222']);
    // inactive pixels are not served
    await pixels.saveOffer(
      owner.id,
      offer.id,
      input({ version: 1, isActive: false, capiToken: '' }),
    );
    expect(
      (await pixels.applicable(platform.id, code1, offer.id)).pixels.map(
        (p) => p.pixelId,
      ),
    ).toEqual(['11111']);
    // a person removed from every list stops contributing
    await pixels.saveMine(
      aff1.id,
      platform.id,
      input({ version: 2, pixelId: '77777', capiToken: '' }),
    );
    expect(
      (await pixels.applicable(platform.id, code1, undefined)).pixels.map(
        (p) => p.pixelId,
      ),
    ).toEqual(['11111', '77777']);
    await f.savePlatform({ defaultPercentageBps: 500, affiliates: [] }, 1);
    expect(
      (await pixels.applicable(platform.id, code1, undefined)).pixels.map(
        (p) => p.pixelId,
      ),
    ).toEqual(['11111']);
  },
);
