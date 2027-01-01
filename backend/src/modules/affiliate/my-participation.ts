import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { coproductionInfo } from '../coproduction/coproduction-view';
import { effectivePercentage, type AffiliateProduct } from './affiliate';
import { readAffiliateConfig } from './affiliate-capture';
import { platformIdOfOffer } from './affiliate-platform';
import { effectiveCoproducers } from './margin-affiliate';
import { readMarginConfig } from './margin-affiliate-capture';

type Tx = Prisma.TransactionClient;

/** Own shares on one platform or offer, in basis points; null when the person has no such share. */
export type MyShare = {
  product: AffiliateProduct;
  id: string;
  name: string;
  /** Offers only: public checkout code, null while the offer is inactive. */
  offerCode: string | null;
  /** Code for this scope's links; null when the person is not an affiliate in it. */
  affiliateCode: string | null;
  coproducerBps: number | null;
  affiliateBps: number | null;
  marginCoproducerBps: number | null;
  marginAffiliateBps: number | null;
  /** Both product roles: the single one paid on a sale made through the person's own link. */
  paidOnOwnLink: 'affiliate' | 'coproducer' | null;
};

type OfferRow = {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  platformTag: string | null;
};

/** Offers whose own lists (not inherited ones) name the person, in any of the four roles. */
async function listedOfferIds(tx: Tx, userId: string): Promise<string[]> {
  const listed = JSON.stringify([{ userId }]);
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "productId" AS id FROM "AffiliateAgreement"
      WHERE product = 'ofertas' AND affiliates @> ${listed}::jsonb
    UNION SELECT "productId" FROM "CoproductionAgreement"
      WHERE product = 'ofertas' AND mode = 'OWN' AND participants @> ${listed}::jsonb
    UNION SELECT "productId" FROM "MarginAffiliateAgreement"
      WHERE product = 'ofertas' AND (affiliates @> ${listed}::jsonb OR coproducers @> ${listed}::jsonb)`;
  return rows.map((row) => row.id);
}

/**
 * What the person earns on one platform (plus its offers that list them) or on one offer, and the
 * data to build their affiliate links. Read-only; never carries other participants.
 */
export async function myParticipation(
  tx: Tx,
  userId: string,
  product: AffiliateProduct,
  id: string,
) {
  const actor = await tx.user.findUnique({ where: { id: userId } });
  if (
    !actor?.isActive ||
    actor.isPurged ||
    actor.role !== 'USER' ||
    actor.clientStatus !== 'APPROVED'
  )
    throw new ForbiddenException(
      'Participações exclusivas de clientes aprovados',
    );

  const offerSelect = {
    id: true,
    name: true,
    code: true,
    isActive: true,
    platformTag: true,
  } as const;
  const requested: OfferRow | null =
    product === 'ofertas'
      ? await tx.offer.findUnique({ where: { id }, select: offerSelect })
      : null;
  if (product === 'ofertas' && !requested)
    throw new NotFoundException('Oferta não encontrada');
  const platformId = requested
    ? await platformIdOfOffer(tx, id, requested.platformTag ?? undefined)
    : id;
  const platform = platformId
    ? await tx.platform.findUnique({ where: { id: platformId } })
    : null;
  if (!platform?.isActive)
    throw new NotFoundException('Plataforma não encontrada');
  if (platform.ownerUserId === userId)
    throw new ForbiddenException(
      'O proprietário não participa da própria venda',
    );

  let offers: OfferRow[] = requested ? [requested] : [];
  if (!requested) {
    const listed = await tx.offer.findMany({
      where: {
        id: { in: await listedOfferIds(tx, userId) },
        ownerUserId: { not: userId },
      },
      select: offerSelect,
      orderBy: { name: 'asc' },
    });
    const platforms = await Promise.all(
      listed.map((offer) =>
        platformIdOfOffer(tx, offer.id, offer.platformTag ?? undefined),
      ),
    );
    offers = listed.filter((_, index) => platforms[index] === platform.id);
  }

  const [affiliates, margin] = await Promise.all([
    readAffiliateConfig(tx, 'plataformas', platform.id),
    readMarginConfig(tx, 'plataformas', platform.id),
  ]);
  const codeRows = await tx.$queryRaw<
    { code: string; offerId: string | null }[]
  >`SELECT code, "offerId" FROM "AffiliateCode" WHERE "platformId" = ${platform.id} AND "userId" = ${userId}`;
  const platformCode =
    codeRows.find((row) => row.offerId === null)?.code ?? null;
  // The platform code is also valid on the offers.
  const codeFor = (offer: OfferRow | null) =>
    codeRows.find((row) => offer && row.offerId === offer.id)?.code ??
    platformCode;
  const items = [{ id: platform.id }, ...offers];
  const [platformCopro, offerCopro, ownOfferCopro] = await Promise.all([
    coproductionInfo(tx, 'plataformas', userId, [items[0]]),
    coproductionInfo(tx, 'ofertas', userId, offers),
    tx.coproductionAgreement.findMany({
      where: {
        product: 'ofertas',
        mode: 'OWN',
        productId: { in: offers.map((offer) => offer.id) },
      },
      select: { productId: true },
    }),
  ]);
  const ownCopro = new Set(ownOfferCopro.map((row) => row.productId));

  const share = async (offer: OfferRow | null): Promise<MyShare> => {
    const [offerAffiliates, offerMargin] = offer
      ? await Promise.all([
          readAffiliateConfig(tx, 'ofertas', offer.id),
          readMarginConfig(tx, 'ofertas', offer.id),
        ])
      : [null, null];
    const coproducerBps =
      (offer ? offerCopro.get(offer.id) : platformCopro.get(platform.id))
        ?.myPercentageBps ?? null;
    const affiliate = effectivePercentage(userId, offerAffiliates, affiliates);
    const marginCoproducerBps =
      effectiveCoproducers(offerMargin, margin).find((c) => c.userId === userId)
        ?.percentageBps ?? null;
    // Same person in the margin: the coproducer wins (see captureMarginAffiliate).
    const marginAffiliateBps =
      marginCoproducerBps === null
        ? (effectivePercentage(userId, offerMargin, margin)?.percentageBps ??
          null)
        : null;
    return {
      product: offer ? 'ofertas' : 'plataformas',
      id: offer?.id ?? platform.id,
      name: offer?.name ?? platform.name,
      offerCode: offer?.isActive ? offer.code : null,
      coproducerBps,
      affiliateBps: affiliate?.percentageBps ?? null,
      marginCoproducerBps,
      marginAffiliateBps,
      affiliateCode:
        affiliate || marginAffiliateBps !== null ? codeFor(offer) : null,
      // Same rule as `dedupOverlap`: the offer level beats the platform's, a tie goes to coproducer.
      paidOnOwnLink:
        coproducerBps === null || !affiliate
          ? null
          : affiliate.level === 'offer' && !(offer && ownCopro.has(offer.id))
            ? 'affiliate'
            : 'coproducer',
    };
  };

  const shares = (
    await Promise.all(
      (requested ? offers : [null, ...offers]).map((offer) => share(offer)),
    )
  ).filter(
    (row) =>
      (row.coproducerBps ??
        row.affiliateBps ??
        row.marginCoproducerBps ??
        row.marginAffiliateBps) !== null,
  );
  if (!shares.length)
    throw new ForbiddenException('Você não participa deste produto');

  const isAffiliate = shares.some(
    (row) => row.affiliateBps !== null || row.marginAffiliateBps !== null,
  );
  const code = isAffiliate ? codeFor(requested) : null;
  return {
    data: {
      code,
      linkBaseUrls: code ? (affiliates?.linkBaseUrls ?? []) : [],
      shares,
    },
  };
}
