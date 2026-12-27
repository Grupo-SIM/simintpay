import { randomUUID } from 'node:crypto';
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
import { sendCapiEvent } from './meta-capi';
import {
  affiliateKey,
  affiliateOfferKey,
  coproducerKey,
  coproducerOfferKey,
  offerKey,
  PERSON_REF,
  personRef,
  platformKey,
  presentPixel,
  tokenHint,
  validatePixelInput,
  type PixelLevel,
  type PixelView,
  type SelfRole,
} from './pixel';
import { readTrackingConfig } from './checkout-tracking';
import { selectPixels } from './select-pixels';

type Tx = Prisma.TransactionClient;
/** One destination that applies to a visit or sale. */
export type PixelTarget = {
  level: PixelLevel;
  scopeKey: string;
  pixelId: string;
  tokenCipher: string;
};
type Meta = {
  level: PixelLevel;
  platformId: string | null;
  offerId?: string;
  userId?: string;
};
/** What a participant edits: the platform's pixel or, with `offerId`, the one on that offer. */
type Target = { platformId?: string; offerId?: string };
type Actor = { id: string; role: string; clientStatus: string | null };

/** Offers whose platform resolves to this one (same rule as the affiliate capture). */
async function platformOfferIds(tx: Tx, tag: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT o.id FROM "Offer" o JOIN "User" u ON u.id = o."ownerUserId" WHERE upper(coalesce(o."platformTag", (SELECT tag FROM "Platform" WHERE id = u."platformId"))) = ${tag.toUpperCase()}`;
  return rows.map((r) => r.id);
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

/** Offers whose own agreement lists the person (inherited participation does not count). */
async function listedOfferIds(
  tx: Tx,
  userId: string,
  role: SelfRole,
): Promise<Set<string>> {
  const rows =
    role === 'affiliate'
      ? await tx.$queryRaw<
          { productId: string }[]
        >`SELECT "productId" FROM "AffiliateAgreement" WHERE product = 'ofertas' AND affiliates @> ${JSON.stringify([{ userId }])}::jsonb`
      : await tx.$queryRaw<
          { productId: string }[]
        >`SELECT "productId" FROM "CoproductionAgreement" WHERE product = 'ofertas' AND mode = 'OWN' AND participants @> ${JSON.stringify([{ userId }])}::jsonb`;
  return new Set(rows.map((r) => r.productId));
}

/** Platforms where the person is a coproducer (platform agreement or one of its offers'). */
async function coproducerPlatformIds(tx: Tx, userId: string) {
  const rows = await tx.$queryRaw<
    { product: string; productId: string }[]
  >`SELECT product, "productId" FROM "CoproductionAgreement" WHERE mode = 'OWN' AND participants @> ${JSON.stringify([{ userId }])}::jsonb`;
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

/**
 * Coproducers that apply to a sale: the platform's agreement, replaced by the offer's own agreement
 * when the offer has one (same rule as the coproduction settlement).
 */
async function effectiveCoproducerIds(
  tx: Tx,
  platformId: string,
  offerId?: string,
) {
  const own = offerId
    ? await tx.coproductionAgreement.findUnique({
        where: {
          product_productId: { product: 'ofertas', productId: offerId },
        },
      })
    : null;
  const agreement =
    own?.mode === 'OWN'
      ? own
      : await tx.coproductionAgreement.findUnique({
          where: {
            product_productId: {
              product: 'plataformas',
              productId: platformId,
            },
          },
        });
  if (!agreement || agreement.mode !== 'OWN') return [];
  return ((agreement.participants as { userId?: string }[]) ?? [])
    .map((p) => p.userId)
    .filter((id): id is string => Boolean(id));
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
  async platformScope(tx: Tx, actorId: string, platformId: string) {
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

  /** Offer owner, active admin or approved owner of the offer's platform. The offer may be standalone. */
  async offerScope(tx: Tx, actorId: string, offerId: string) {
    const offer = await tx.offer.findUnique({
      where: { id: offerId },
      select: { id: true, ownerUserId: true, platformTag: true },
    });
    if (!offer) throw new NotFoundException('Oferta não encontrada');
    const actor = await this.actor(tx, actorId);
    const platformId = await platformIdOfOffer(
      tx,
      offerId,
      offer.platformTag ?? undefined,
    );
    if (!this.isAdmin(actor)) {
      const platformOwner = platformId
        ? (
            await tx.platform.findUnique({
              where: { id: platformId },
              select: { ownerUserId: true },
            })
          )?.ownerUserId === actor.id
        : false;
      if (
        actor.clientStatus !== 'APPROVED' ||
        (offer.ownerUserId !== actor.id && !platformOwner)
      )
        throw new ForbiddenException(
          'Pixels restritos ao proprietário aprovado ou administrador',
        );
    }
    return { offer, platformId };
  }

  /**
   * The participant's own scope: approved customer listed in that role, never an owner. On a platform
   * the person must be listed on it or on one of its offers; on an offer, only the offer's own list
   * counts (participation inherited from the platform keeps using the platform pixel).
   */
  private async selfScope(
    tx: Tx,
    actorId: string,
    role: SelfRole,
    target: Target,
  ): Promise<{ platformId: string; offerId?: string }> {
    const actor = await this.actor(tx, actorId);
    const approved = actor.role === 'USER' && actor.clientStatus === 'APPROVED';
    const denied = new ForbiddenException(
      role === 'affiliate'
        ? 'Você não é afiliado desta plataforma ou oferta'
        : 'Você não é coprodutor desta plataforma ou oferta',
    );
    let platformId = target.platformId;
    let offerOwner: string | undefined;
    if (target.offerId) {
      const offer = await tx.offer.findUnique({
        where: { id: target.offerId },
        select: { id: true, ownerUserId: true, platformTag: true },
      });
      if (!offer) throw new NotFoundException('Oferta não encontrada');
      offerOwner = offer.ownerUserId;
      platformId =
        (await platformIdOfOffer(
          tx,
          offer.id,
          offer.platformTag ?? undefined,
        )) ?? undefined;
    }
    const platform = platformId
      ? await tx.platform.findUnique({ where: { id: platformId } })
      : null;
    if (!platform || !platform.isActive)
      throw new NotFoundException('Plataforma não encontrada');
    if (
      !approved ||
      platform.ownerUserId === actor.id ||
      offerOwner === actor.id
    )
      throw denied;
    const listed = target.offerId
      ? (await listedOfferIds(tx, actor.id, role)).has(target.offerId)
      : (
          await (role === 'affiliate'
            ? affiliatePlatformIds(tx, actor.id)
            : coproducerPlatformIds(tx, actor.id))
        ).has(platform.id);
    if (!listed) throw denied;
    return { platformId: platform.id, offerId: target.offerId };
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
    const last = await tx.pixelConfigRevision.findFirst({
      where: { scopeKey: key },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    // After a removal the history continues: the next saved version never reuses a revision.
    const version = Math.max(previous?.version ?? 0, last?.version ?? 0) + 1;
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
        isActive: true,
        version,
        actorId,
      },
      update: {
        pixelId: input.pixelId,
        tokenCipher,
        tokenHint: hint,
        isActive: true,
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
        isActive: true,
        actorId,
      },
    });
    return { data: presentPixel(row) };
  }

  /** Deletes the pixel and its token; the audit keeps a token-free "removed" revision. */
  private async remove(
    tx: Tx,
    key: string,
    meta: Meta,
    actorId: string,
    version: number,
  ) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pixel:${key}`}, 0))::text`;
    const previous = await tx.pixelConfig.findUnique({
      where: { scopeKey: key },
    });
    if (!previous) throw new NotFoundException('Pixel não configurado');
    if (previous.version !== version)
      throw new ConflictException(
        'Pixel alterado por outra sessão. Recarregue antes de remover.',
      );
    await tx.pixelConfig.delete({ where: { scopeKey: key } });
    await tx.pixelConfigRevision.create({
      data: {
        scopeKey: key,
        version: version + 1,
        level: meta.level,
        pixelId: previous.pixelId,
        tokenHint: previous.tokenHint,
        tokenChanged: true,
        isActive: false,
        removed: true,
        actorId,
      },
    });
    return { data: presentPixel(null) };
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

  removePlatform(actorId: string, platformId: string, version: number) {
    return this.prisma.$transaction(async (tx) => {
      await this.platformScope(tx, actorId, platformId);
      return this.remove(
        tx,
        platformKey(platformId),
        { level: 'platform', platformId },
        actorId,
        version,
      );
    });
  }

  removeOffer(actorId: string, offerId: string, version: number) {
    return this.prisma.$transaction(async (tx) => {
      const { platformId } = await this.offerScope(tx, actorId, offerId);
      return this.remove(
        tx,
        offerKey(offerId),
        { level: 'offer', platformId, offerId },
        actorId,
        version,
      );
    });
  }

  private async sendTest(
    load: (tx: Tx) => Promise<string>,
    body: unknown,
  ): Promise<{ data: { ok: boolean; error?: string } }> {
    const raw =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).testEventCode
        : undefined;
    const code = typeof raw === 'string' ? raw.trim() : '';
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(code))
      throw new BadRequestException('Código de teste da Meta inválido');
    const row = await this.prisma.$transaction(async (tx) => {
      const key = await load(tx);
      const found = await tx.pixelConfig.findUnique({
        where: { scopeKey: key },
      });
      if (!found) throw new NotFoundException('Pixel não configurado');
      return found;
    });
    let token: string;
    try {
      token = decryptPlatformSecret(row.tokenCipher);
    } catch {
      return { data: { ok: false, error: 'Token do pixel ilegível' } };
    }
    const result = await sendCapiEvent(
      row.pixelId,
      token,
      {
        event_name: 'PageView',
        event_id: `test_${randomUUID()}`,
        event_time: Math.floor(Date.now() / 1000),
        action_source: 'website',
        user_data: { client_user_agent: 'SimIntPay/TestEvent' },
      },
      0,
      code,
    );
    return {
      data: result.ok ? { ok: true } : { ok: false, error: result.error },
    };
  }

  testPlatform(actorId: string, platformId: string, body: unknown) {
    return this.sendTest(async (tx) => {
      await this.platformScope(tx, actorId, platformId);
      return platformKey(platformId);
    }, body);
  }

  testOffer(actorId: string, offerId: string, body: unknown) {
    return this.sendTest(async (tx) => {
      await this.offerScope(tx, actorId, offerId);
      return offerKey(offerId);
    }, body);
  }

  testMine(actorId: string, role: SelfRole, target: Target, body: unknown) {
    return this.sendTest(async (tx) => {
      const scope = await this.selfScope(tx, actorId, role, target);
      return this.selfKey(role, scope, actorId);
    }, body);
  }

  testPerson(
    actorId: string,
    target: Target,
    role: SelfRole,
    ref: string,
    body: unknown,
  ) {
    return this.sendTest(async (tx) => {
      const { key } = await this.listedPerson(tx, actorId, target, role, ref);
      return key;
    }, body);
  }

  private selfKey(
    role: SelfRole,
    scope: { platformId: string; offerId?: string },
    userId: string,
  ) {
    if (scope.offerId)
      return role === 'affiliate'
        ? affiliateOfferKey(scope.offerId, userId)
        : coproducerOfferKey(scope.offerId, userId);
    return role === 'affiliate'
      ? affiliateKey(scope.platformId, userId)
      : coproducerKey(scope.platformId, userId);
  }

  private async roles(tx: Tx, actor: Actor, platformIds?: string[]) {
    const approved = actor.role === 'USER' && actor.clientStatus === 'APPROVED';
    const [affiliate, coproducer] = approved
      ? await Promise.all([
          affiliatePlatformIds(tx, actor.id),
          coproducerPlatformIds(tx, actor.id),
        ])
      : [new Set<string>(), new Set<string>()];
    const ids = [...new Set([...affiliate, ...coproducer])].filter(
      (id) => !platformIds || platformIds.includes(id),
    );
    const [platforms, codes, pixels] = await Promise.all([
      tx.platform.findMany({
        where: {
          id: { in: ids },
          isActive: true,
          ownerUserId: { not: actor.id },
        },
        select: { id: true, name: true },
      }),
      tx.affiliateCode.findMany({
        where: { userId: actor.id, platformId: { in: ids } },
      }),
      tx.pixelConfig.findMany({
        where: {
          userId: actor.id,
          level: { in: ['affiliate', 'coproducer'] },
          offerId: null,
          platformId: { in: ids },
        },
      }),
    ]);
    const code = new Map(codes.map((c) => [c.platformId, c.code]));
    const pixel = new Map(pixels.map((p) => [p.scopeKey, p]));
    return platforms
      .map((p) => ({
        platformId: p.id,
        name: p.name,
        affiliate: affiliate.has(p.id)
          ? {
              code: code.get(p.id) ?? null,
              pixel: presentPixel(
                pixel.get(affiliateKey(p.id, actor.id)) ?? null,
              ),
            }
          : null,
        coproducer: coproducer.has(p.id)
          ? {
              pixel: presentPixel(
                pixel.get(coproducerKey(p.id, actor.id)) ?? null,
              ),
            }
          : null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * People of one level (platform or offer) that the owner/admin manages: owner scope plus the level's
   * own affiliate list or OWN coproduction agreement (never inherited participation). A standalone
   * offer has no platform to serve a pixel, so it has no manageable people.
   */
  private async peopleScope(tx: Tx, actorId: string, target: Target) {
    if (target.offerId) {
      const { platformId } = await this.offerScope(tx, actorId, target.offerId);
      return platformId ? { platformId, offerId: target.offerId } : null;
    }
    await this.platformScope(tx, actorId, target.platformId!);
    return { platformId: target.platformId!, offerId: undefined };
  }

  private async listedUsers(
    tx: Tx,
    scope: { platformId: string; offerId?: string },
    role: SelfRole,
  ) {
    const product = scope.offerId ? 'ofertas' : 'plataformas';
    const productId = scope.offerId ?? scope.platformId;
    const key = { product_productId: { product, productId } };
    const row =
      role === 'affiliate'
        ? await tx.affiliateAgreement.findUnique({ where: key })
        : await tx.coproductionAgreement.findUnique({ where: key });
    if (!row || ('mode' in row && row.mode !== 'OWN')) return [];
    const list =
      role === 'affiliate'
        ? (row as { affiliates: unknown }).affiliates
        : (row as { participants: unknown }).participants;
    const ids = ((Array.isArray(list) ? list : []) as { userId?: string }[])
      .map((p) => p.userId)
      .filter((id): id is string => typeof id === 'string');
    return tx.user.findMany({
      where: { id: { in: ids }, isActive: true, isPurged: false },
      select: { id: true, email: true },
      orderBy: { id: 'asc' },
    });
  }

  /** Pixel state of every listed affiliate and coproducer of the level: no e-mail, no token. */
  listPeople(actorId: string, target: Target) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.peopleScope(tx, actorId, target);
      if (!scope) return { data: { people: [] } };
      const roles = ['affiliate', 'coproducer'] as const;
      const listed = await Promise.all(
        roles.map(async (role) => ({
          role,
          users: await this.listedUsers(tx, scope, role),
        })),
      );
      const rows = await tx.pixelConfig.findMany({
        where: {
          scopeKey: {
            in: listed.flatMap(({ role, users }) =>
              users.map((u) => this.selfKey(role, scope, u.id)),
            ),
          },
        },
      });
      const byKey = new Map(rows.map((r) => [r.scopeKey, r]));
      return {
        data: {
          people: listed.flatMap(({ role, users }) =>
            users.map((u) => {
              const pixel = presentPixel(
                byKey.get(this.selfKey(role, scope, u.id)) ?? null,
              );
              return {
                ref: personRef(u.email),
                role,
                configured: pixel.configured,
                pixelId: pixel.pixelId,
                tokenHint: pixel.tokenHint,
                version: pixel.version,
              };
            }),
          ),
        },
      };
    });
  }

  /** Resolves a listed person of the level by opaque reference; unlisted people are 404. */
  private async listedPerson(
    tx: Tx,
    actorId: string,
    target: Target,
    role: SelfRole,
    ref: string,
  ) {
    const scope = await this.peopleScope(tx, actorId, target);
    if (!scope)
      throw new NotFoundException(
        'Oferta avulsa não tem pixel de participantes',
      );
    const user = PERSON_REF.test(ref)
      ? (await this.listedUsers(tx, scope, role)).find(
          (u) => personRef(u.email) === ref,
        )
      : undefined;
    if (!user)
      throw new NotFoundException('Pessoa não consta na lista deste nível');
    return {
      key: this.selfKey(role, scope, user.id),
      meta: {
        level: role,
        platformId: scope.platformId,
        offerId: scope.offerId,
        userId: user.id,
      } satisfies Meta,
    };
  }

  /** Owner/admin reads one listed person's pixel (hint only, never the token). */
  getPerson(actorId: string, target: Target, role: SelfRole, ref: string) {
    return this.prisma.$transaction(async (tx) => {
      const { key } = await this.listedPerson(tx, actorId, target, role, ref);
      return { data: await this.read(tx, key) };
    });
  }

  /** Owner/admin sets or replaces a listed person's pixel; the revision records the owner/admin. */
  savePerson(
    actorId: string,
    target: Target,
    role: SelfRole,
    ref: string,
    body: unknown,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { key, meta } = await this.listedPerson(
        tx,
        actorId,
        target,
        role,
        ref,
      );
      return this.write(tx, key, meta, actorId, body);
    });
  }

  removePerson(
    actorId: string,
    target: Target,
    role: SelfRole,
    ref: string,
    version: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { key, meta } = await this.listedPerson(
        tx,
        actorId,
        target,
        role,
        ref,
      );
      return this.remove(tx, key, meta, actorId, version);
    });
  }

  /** Platforms where the actor is an affiliate and/or coproducer, each role with the actor's own pixel. */
  mine(actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, actorId);
      return { data: { platforms: await this.roles(tx, actor) } };
    });
  }

  /** The actor's roles on one platform (no role is a 403 for the dialog). */
  mineOn(actorId: string, platformId: string) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, actorId);
      const [row] = await this.roles(tx, actor, [platformId]);
      if (!row)
        throw new ForbiddenException('Você não participa desta plataforma');
      return { data: row };
    });
  }

  /**
   * Offers where the actor is on the offer's own affiliate list or coproduction agreement (inherited
   * participation does not count). Read-only and minimal: id, name and the actor's roles, nothing else.
   */
  mineOffers(actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, actorId);
      if (actor.role !== 'USER' || actor.clientStatus !== 'APPROVED')
        return { data: { offers: [] } };
      const [affiliate, coproducer] = await Promise.all([
        listedOfferIds(tx, actor.id, 'affiliate'),
        listedOfferIds(tx, actor.id, 'coproducer'),
      ]);
      const ids = [...new Set([...affiliate, ...coproducer])];
      const offers = await tx.offer.findMany({
        where: { id: { in: ids }, ownerUserId: { not: actor.id } },
        select: { id: true, name: true, platformTag: true },
      });
      const rows = await Promise.all(
        offers.map(async (offer) => {
          const platformId = await platformIdOfOffer(
            tx,
            offer.id,
            offer.platformTag ?? undefined,
          );
          const platform = platformId
            ? await tx.platform.findUnique({
                where: { id: platformId },
                select: { isActive: true, ownerUserId: true },
              })
            : null;
          // same gate as the participant scope: active platform, and never the platform owner
          if (!platform?.isActive || platform.ownerUserId === actor.id)
            return null;
          return {
            offerId: offer.id,
            name: offer.name,
            roles: [
              ...(affiliate.has(offer.id) ? ['affiliate' as const] : []),
              ...(coproducer.has(offer.id) ? ['coproducer' as const] : []),
            ],
          };
        }),
      );
      return {
        data: {
          offers: rows
            .filter((row) => row !== null)
            .sort((a, b) => a.name.localeCompare(b.name)),
        },
      };
    });
  }

  /** The actor's roles on one offer: only the offer's own lists count. */
  mineOnOffer(actorId: string, offerId: string) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, actorId);
      const found = await Promise.all(
        (['affiliate', 'coproducer'] as const).map(async (role) => {
          try {
            const scope = await this.selfScope(tx, actorId, role, { offerId });
            return [
              role,
              {
                pixel: await this.read(tx, this.selfKey(role, scope, actor.id)),
              },
            ] as const;
          } catch (error) {
            if (error instanceof NotFoundException) throw error;
            return [role, null] as const;
          }
        }),
      );
      const row = Object.fromEntries(found) as {
        affiliate: { pixel: PixelView } | null;
        coproducer: { pixel: PixelView } | null;
      };
      if (!row.affiliate && !row.coproducer)
        throw new ForbiddenException('Você não participa desta oferta');
      return { data: { offerId, ...row } };
    });
  }

  getMine(actorId: string, role: SelfRole, target: Target) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.selfScope(tx, actorId, role, target);
      return {
        data: await this.read(tx, this.selfKey(role, scope, actorId)),
      };
    });
  }

  saveMine(actorId: string, role: SelfRole, target: Target, body: unknown) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.selfScope(tx, actorId, role, target);
      return this.write(
        tx,
        this.selfKey(role, scope, actorId),
        {
          level: role,
          platformId: scope.platformId,
          offerId: scope.offerId,
          userId: actorId,
        },
        actorId,
        body,
      );
    });
  }

  removeMine(actorId: string, role: SelfRole, target: Target, version: number) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.selfScope(tx, actorId, role, target);
      return this.remove(
        tx,
        this.selfKey(role, scope, actorId),
        {
          level: role,
          platformId: scope.platformId,
          offerId: scope.offerId,
          userId: actorId,
        },
        actorId,
        version,
      );
    });
  }

  /**
   * Server-to-server read for the integrator: active pixels that receive the events of a visit or
   * sale — only the winning set (see `selectPixels`) and without repeating a pixel id. Unknown or
   * invalid `aff`/`offer` never fail: they just contribute nothing.
   */
  async applicable(platformId: string, aff?: string, offer?: string) {
    const targets = await this.targets(platformId, aff, offer);
    const platform = await this.prisma.platform.findUnique({
      where: { id: platformId },
      select: { checkoutTracking: true },
    });
    const consentMode = readTrackingConfig(
      platform?.checkoutTracking,
    ).consentMode;
    return {
      pixels: selectPixels(targets).map((t) => ({
        level: t.level,
        pixelId: t.pixelId,
        capiToken: decryptPlatformSecret(t.tokenCipher),
      })),
      consentMode,
    };
  }

  /** Only pixel of an offer outside any platform: there are no participants there. */
  async standaloneTargets(offerId: string): Promise<PixelTarget[]> {
    const row = await this.prisma.pixelConfig.findUnique({
      where: { scopeKey: offerKey(offerId) },
    });
    return row
      ? [
          {
            level: 'offer',
            scopeKey: row.scopeKey,
            pixelId: row.pixelId,
            tokenCipher: row.tokenCipher,
          },
        ]
      : [];
  }

  /** Pixel of each level that applies, general to specific, token still encrypted. May repeat a pixel id. */
  async targets(
    platformId: string,
    aff?: string,
    offer?: string,
  ): Promise<PixelTarget[]> {
    return this.prisma.$transaction(async (tx) => {
      const platform = await tx.platform.findUnique({
        where: { id: platformId },
      });
      if (!platform) return [];
      // Each entry is one destination; `keys` lists its candidates, most specific first (a person's
      // pixel on the offer replaces their platform pixel; the offer/platform levels are separate).
      const entries: { level: PixelLevel; keys: string[] }[] = [
        { level: 'platform', keys: [platformKey(platformId)] },
      ];
      let offerId: string | undefined;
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
        ) {
          offerId = found.id;
          entries.push({ level: 'offer', keys: [offerKey(found.id)] });
        }
      }
      const listedOnOffer = async (role: SelfRole, userId: string) =>
        offerId ? (await listedOfferIds(tx, userId, role)).has(offerId) : false;
      const coproducers = await tx.user.findMany({
        where: {
          id: { in: await effectiveCoproducerIds(tx, platformId, offerId) },
          isActive: true,
          isPurged: false,
          clientStatus: 'APPROVED',
        },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      for (const c of coproducers)
        entries.push({
          level: 'coproducer',
          keys: [
            ...((await listedOnOffer('coproducer', c.id))
              ? [coproducerOfferKey(offerId!, c.id)]
              : []),
            coproducerKey(platformId, c.id),
          ],
        });
      if (aff && /^[A-Za-z0-9_-]{3,40}$/.test(aff)) {
        const row = await tx.affiliateCode.findFirst({
          where: {
            platformId,
            code: aff,
            user: { isActive: true, isPurged: false, clientStatus: 'APPROVED' },
          },
        });
        if (row && (await affiliatePlatformIds(tx, row.userId)).has(platformId))
          entries.push({
            level: 'affiliate',
            keys: [
              ...((await listedOnOffer('affiliate', row.userId))
                ? [affiliateOfferKey(offerId!, row.userId)]
                : []),
              affiliateKey(platformId, row.userId),
            ],
          });
      }
      const rows = await tx.pixelConfig.findMany({
        where: { scopeKey: { in: entries.flatMap((e) => e.keys) } },
      });
      const byKey = new Map(rows.map((r) => [r.scopeKey, r]));
      return entries.flatMap(({ level, keys }) => {
        const row = keys.map((k) => byKey.get(k)).find(Boolean);
        return row
          ? [
              {
                level,
                scopeKey: row.scopeKey,
                pixelId: row.pixelId,
                tokenCipher: row.tokenCipher,
              },
            ]
          : [];
      });
    });
  }
}
