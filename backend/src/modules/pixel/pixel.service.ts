import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { platformIdOfOffer } from '../affiliate/affiliate-platform';
import {
  decryptPlatformSecret,
  encryptPlatformSecret,
} from '../platform-integrations/platform-secrets';
import {
  affiliateKey,
  offerKey,
  platformKey,
  presentPixel,
  tokenHint,
  validatePixelInput,
  type PixelLevel,
} from './pixel';

type Tx = Prisma.TransactionClient;
type Meta = {
  level: PixelLevel;
  platformId: string;
  offerId?: string;
  userId?: string;
};
type Actor = { id: string; role: string; clientStatus: string | null };

/** Offers whose platform resolves to this one (same rule as the affiliate capture). */
async function platformOfferIds(tx: Tx, tag: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT o.id FROM "Offer" o JOIN "User" u ON u.id = o."ownerUserId" WHERE upper(coalesce(o."platformTag", (SELECT tag FROM "Platform" WHERE id = u."platformId"))) = ${tag.toUpperCase()}`;
  return rows.map((r) => r.id);
}

/** People listed as affiliates of the platform itself or of any of its offers. */
export async function platformAffiliateUserIds(
  tx: Tx,
  platformId: string,
  tag: string,
): Promise<Set<string>> {
  const offerIds = await platformOfferIds(tx, tag);
  const agreements = await tx.affiliateAgreement.findMany({
    where: {
      OR: [
        { product: 'plataformas', productId: platformId },
        ...(offerIds.length
          ? [{ product: 'ofertas', productId: { in: offerIds } }]
          : []),
      ],
    },
    select: { affiliates: true },
  });
  const ids = new Set<string>();
  for (const a of agreements)
    for (const e of (a.affiliates as { userId?: string }[]) ?? [])
      if (e.userId) ids.add(e.userId);
  return ids;
}

/** Platforms where the person is listed (directly or through an offer). */
async function affiliatePlatformIds(tx: Tx, userId: string) {
  const rows = await tx.$queryRaw<
    { product: string; productId: string }[]
  >`SELECT product, "productId" FROM "AffiliateAgreement" WHERE affiliates @> ${JSON.stringify([{ userId }])}::jsonb`;
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.product === 'plataformas') ids.add(r.productId);
    else {
      const id = await platformIdOfOffer(tx, r.productId);
      if (id) ids.add(id);
    }
  }
  return ids;
}

@Injectable()
export class PixelService {
  constructor(private readonly prisma: PrismaService) {}

  private async actor(tx: Tx, actorId: string): Promise<Actor> {
    const u = await tx.user.findUnique({ where: { id: actorId } });
    if (!u?.isActive || u.isPurged)
      throw new ForbiddenException('Conta inativa');
    return u;
  }

  private isAdmin(a: Actor) {
    return a.role === 'ADMIN';
  }

  /** Active admin, or approved owner of the platform (the platform's own pixel and its affiliates'). */
  private async platformScope(tx: Tx, actorId: string, platformId: string) {
    const platform = await tx.platform.findUnique({
      where: { id: platformId },
    });
    if (!platform) throw new NotFoundException('Plataforma não encontrada');
    const actor = await this.actor(tx, actorId);
    if (
      !this.isAdmin(actor) &&
      (actor.clientStatus !== 'APPROVED' || platform.ownerUserId !== actor.id)
    )
      throw new ForbiddenException(
        'Pixels restritos ao proprietário aprovado ou administrador',
      );
    return platform;
  }

  private async offerScope(tx: Tx, actorId: string, offerId: string) {
    const offer = await tx.offer.findUnique({
      where: { id: offerId },
      select: { id: true, ownerUserId: true, platformTag: true },
    });
    if (!offer) throw new NotFoundException('Oferta não encontrada');
    const actor = await this.actor(tx, actorId);
    if (
      !this.isAdmin(actor) &&
      (actor.clientStatus !== 'APPROVED' || offer.ownerUserId !== actor.id)
    )
      throw new ForbiddenException(
        'Pixels restritos ao proprietário aprovado ou administrador',
      );
    const platformId = await platformIdOfOffer(
      tx,
      offerId,
      offer.platformTag ?? undefined,
    );
    if (!platformId)
      throw new BadRequestException(
        'Pixels exigem uma oferta vinculada a uma plataforma ativa',
      );
    return { offer, platformId };
  }

  /** The affiliate's own scope: approved customer listed on the platform, never its owner. */
  private async selfScope(tx: Tx, actorId: string, platformId: string) {
    const platform = await tx.platform.findUnique({
      where: { id: platformId },
    });
    if (!platform || !platform.isActive)
      throw new NotFoundException('Plataforma não encontrada');
    const actor = await this.actor(tx, actorId);
    if (
      actor.role !== 'USER' ||
      actor.clientStatus !== 'APPROVED' ||
      platform.ownerUserId === actor.id ||
      !(await affiliatePlatformIds(tx, actor.id)).has(platformId)
    )
      throw new ForbiddenException('Você não é afiliado desta plataforma');
    return platform;
  }

  private async read(tx: Tx, key: string) {
    return presentPixel(
      await tx.pixelConfig.findUnique({ where: { scopeKey: key } }),
    );
  }

  /** Optimistic version + encrypted token; every accepted version leaves a token-free revision. */
  private async write(
    tx: Tx,
    key: string,
    meta: Meta,
    actorId: string,
    body: unknown,
  ) {
    const input = validatePixelInput(body);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pixel:${key}`}, 0))::text`;
    const previous = await tx.pixelConfig.findUnique({
      where: { scopeKey: key },
    });
    if ((previous?.version ?? 0) !== input.version)
      throw new ConflictException(
        'Pixel alterado por outra sessão. Recarregue antes de salvar.',
      );
    if (!previous && !input.capiToken)
      throw new BadRequestException(
        'Informe o token da API de Conversões para cadastrar o pixel',
      );
    const tokenCipher = input.capiToken
      ? encryptPlatformSecret(input.capiToken)
      : previous!.tokenCipher;
    const hint = input.capiToken
      ? tokenHint(input.capiToken)
      : previous!.tokenHint;
    const version = input.version + 1;
    const row = await tx.pixelConfig.upsert({
      where: { scopeKey: key },
      create: {
        scopeKey: key,
        level: meta.level,
        platformId: meta.platformId,
        offerId: meta.offerId ?? null,
        userId: meta.userId ?? null,
        pixelId: input.pixelId,
        tokenCipher,
        tokenHint: hint,
        isActive: input.isActive,
        version,
        actorId,
      },
      update: {
        pixelId: input.pixelId,
        tokenCipher,
        tokenHint: hint,
        isActive: input.isActive,
        version,
        actorId,
        updatedAt: new Date(),
      },
    });
    await tx.pixelConfigRevision.create({
      data: {
        scopeKey: key,
        version,
        level: meta.level,
        pixelId: input.pixelId,
        tokenHint: hint,
        tokenChanged: Boolean(input.capiToken),
        isActive: input.isActive,
        actorId,
      },
    });
    return { data: presentPixel(row) };
  }

  getPlatform(actorId: string, platformId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.platformScope(tx, actorId, platformId);
      return { data: await this.read(tx, platformKey(platformId)) };
    });
  }

  savePlatform(actorId: string, platformId: string, body: unknown) {
    return this.prisma.$transaction(async (tx) => {
      await this.platformScope(tx, actorId, platformId);
      return this.write(
        tx,
        platformKey(platformId),
        { level: 'platform', platformId },
        actorId,
        body,
      );
    });
  }

  getOffer(actorId: string, offerId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.offerScope(tx, actorId, offerId);
      return { data: await this.read(tx, offerKey(offerId)) };
    });
  }

  saveOffer(actorId: string, offerId: string, body: unknown) {
    return this.prisma.$transaction(async (tx) => {
      const { platformId } = await this.offerScope(tx, actorId, offerId);
      return this.write(
        tx,
        offerKey(offerId),
        { level: 'offer', platformId, offerId },
        actorId,
        body,
      );
    });
  }

  /** Affiliates of the platform (or of its offers) with the state of each pixel, for the owner. */
  listAffiliates(actorId: string, platformId: string) {
    return this.prisma.$transaction(async (tx) => {
      const platform = await this.platformScope(tx, actorId, platformId);
      const ids = await platformAffiliateUserIds(tx, platformId, platform.tag);
      const [codes, users, pixels] = await Promise.all([
        tx.affiliateCode.findMany({
          where: { platformId, userId: { in: [...ids] } },
        }),
        tx.user.findMany({
          where: { id: { in: [...ids] } },
          select: { id: true, name: true },
        }),
        tx.pixelConfig.findMany({
          where: { platformId, level: 'affiliate' },
        }),
      ]);
      const name = new Map(users.map((u) => [u.id, u.name]));
      const pixel = new Map(pixels.map((p) => [p.userId, p]));
      return {
        data: {
          affiliates: codes
            .map((c) => ({
              code: c.code,
              name: name.get(c.userId) ?? '',
              pixel: presentPixel(pixel.get(c.userId) ?? null),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        },
      };
    });
  }

  /** Owner/admin edits one affiliate by the public code (never by e-mail or user id). */
  private async affiliateByCode(
    tx: Tx,
    actorId: string,
    platformId: string,
    code: string,
  ) {
    const platform = await this.platformScope(tx, actorId, platformId);
    const row = await tx.affiliateCode.findFirst({
      where: { platformId, code },
    });
    const ids = row
      ? await platformAffiliateUserIds(tx, platformId, platform.tag)
      : new Set<string>();
    if (!row || !ids.has(row.userId))
      throw new NotFoundException('Afiliado não encontrado nesta plataforma');
    return row.userId;
  }

  getAffiliate(actorId: string, platformId: string, code: string) {
    return this.prisma.$transaction(async (tx) => {
      const userId = await this.affiliateByCode(tx, actorId, platformId, code);
      return { data: await this.read(tx, affiliateKey(platformId, userId)) };
    });
  }

  saveAffiliate(
    actorId: string,
    platformId: string,
    code: string,
    body: unknown,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const userId = await this.affiliateByCode(tx, actorId, platformId, code);
      return this.write(
        tx,
        affiliateKey(platformId, userId),
        { level: 'affiliate', platformId, userId },
        actorId,
        body,
      );
    });
  }

  /** Platforms where the actor is an affiliate, each with the actor's own pixel. */
  mine(actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, actorId);
      const ids =
        actor.role === 'USER' && actor.clientStatus === 'APPROVED'
          ? [...(await affiliatePlatformIds(tx, actorId))]
          : [];
      const [platforms, codes, pixels] = await Promise.all([
        tx.platform.findMany({
          where: {
            id: { in: ids },
            isActive: true,
            ownerUserId: { not: actorId },
          },
          select: { id: true, name: true },
        }),
        tx.affiliateCode.findMany({
          where: { userId: actorId, platformId: { in: ids } },
        }),
        tx.pixelConfig.findMany({
          where: { userId: actorId, level: 'affiliate' },
        }),
      ]);
      const code = new Map(codes.map((c) => [c.platformId, c.code]));
      const pixel = new Map(pixels.map((p) => [p.platformId, p]));
      return {
        data: {
          platforms: platforms
            .map((p) => ({
              platformId: p.id,
              name: p.name,
              code: code.get(p.id) ?? null,
              pixel: presentPixel(pixel.get(p.id) ?? null),
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        },
      };
    });
  }

  getMine(actorId: string, platformId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.selfScope(tx, actorId, platformId);
      return { data: await this.read(tx, affiliateKey(platformId, actorId)) };
    });
  }

  saveMine(actorId: string, platformId: string, body: unknown) {
    return this.prisma.$transaction(async (tx) => {
      await this.selfScope(tx, actorId, platformId);
      return this.write(
        tx,
        affiliateKey(platformId, actorId),
        { level: 'affiliate', platformId, userId: actorId },
        actorId,
        body,
      );
    });
  }

  /**
   * Server-to-server read for the integrator: active pixels that apply to a visit or sale, in the
   * order platform, offer, affiliate, without repeating a pixel id. Unknown or invalid `aff`/`offer`
   * never fail: they just contribute nothing. This is the only place the token leaves decrypted.
   */
  async applicable(platformId: string, aff?: string, offer?: string) {
    return this.prisma.$transaction(async (tx) => {
      const platform = await tx.platform.findUnique({
        where: { id: platformId },
      });
      if (!platform) return { pixels: [] };
      const keys: { level: PixelLevel; key: string }[] = [
        { level: 'platform', key: platformKey(platformId) },
      ];
      if (offer && /^[A-Za-z0-9_-]{1,64}$/.test(offer)) {
        const found = await tx.offer.findUnique({
          where: { id: offer },
          select: { id: true, platformTag: true },
        });
        if (
          found &&
          (await platformIdOfOffer(
            tx,
            found.id,
            found.platformTag ?? undefined,
          )) === platformId
        )
          keys.push({ level: 'offer', key: offerKey(found.id) });
      }
      if (aff && /^[A-Za-z0-9_-]{3,40}$/.test(aff)) {
        const row = await tx.affiliateCode.findFirst({
          where: {
            platformId,
            code: aff,
            user: { isActive: true, isPurged: false, clientStatus: 'APPROVED' },
          },
        });
        if (row && (await affiliatePlatformIds(tx, row.userId)).has(platformId))
          keys.push({
            level: 'affiliate',
            key: affiliateKey(platformId, row.userId),
          });
      }
      const rows = await tx.pixelConfig.findMany({
        where: { scopeKey: { in: keys.map((k) => k.key) }, isActive: true },
      });
      const byKey = new Map(rows.map((r) => [r.scopeKey, r]));
      const seen = new Set<string>();
      const pixels: {
        level: PixelLevel;
        pixelId: string;
        capiToken: string;
      }[] = [];
      for (const { level, key } of keys) {
        const row = byKey.get(key);
        if (!row || seen.has(row.pixelId)) continue;
        seen.add(row.pixelId);
        pixels.push({
          level,
          pixelId: row.pixelId,
          capiToken: decryptPlatformSecret(row.tokenCipher),
        });
      }
      return { pixels };
    });
  }
}
