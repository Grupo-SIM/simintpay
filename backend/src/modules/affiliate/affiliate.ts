import { BadRequestException } from '@nestjs/common';
import type { Snapshot } from '../coproduction/coproduction';

export type AffiliateProduct = 'plataformas' | 'ofertas';
export type AffiliateEntry = { userId: string; percentageBps: number | null };
/** Stored configuration of one scope (platform or offer). */
export type AffiliateConfig = {
  version: number;
  defaultPercentageBps: number | null;
  commissionOnRenewals: boolean | null;
  linkBaseUrls: string[];
  affiliates: AffiliateEntry[];
};
/** Audit of the one-person-one-share rule applied to a sale; never carries an e-mail. */
export type Deduplication = {
  /** Which entry of the same person was dropped from this sale. */
  discarded: 'coproducer' | 'affiliate';
  coproducerLevel: 'offer' | 'platform';
  affiliateLevel: 'offer' | 'platform';
  /** Percentage of the dropped entry, in basis points. */
  discardedPercentageBps: number;
};
/** Resolved affiliate of one sale, frozen in the sale snapshot. */
export type AffiliateSnapshot = {
  userId: string;
  code: string;
  name?: string;
  platformId: string;
  /** Effective percentage over the net base, in basis points. */
  percentageBps: number;
  /** Which level provided the percentage. */
  level: 'offer' | 'platform';
  versions: { platform?: number; offer?: number };
  /** Effective renewal option frozen at the first sale. */
  commissionOnRenewals: boolean;
  /** True on the snapshot of a renewal charge. */
  isRenewal?: boolean;
  /** Set when this affiliate replaced the same person's coproducer entry. */
  deduplication?: Deduplication;
};
export type AffiliateInput = {
  version: number;
  defaultPercentageBps: number | null;
  commissionOnRenewals: boolean | null;
  linkBaseUrls: string[];
  affiliates: { email: string; percentageBps: number | null }[];
};

export const emptyConfig = (product: AffiliateProduct): AffiliateConfig => ({
  version: 0,
  defaultPercentageBps: null,
  commissionOnRenewals: product === 'plataformas' ? true : null,
  linkBaseUrls: [],
  affiliates: [],
});

const validPercentage = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 1 &&
  (value as number) <= 10000;

export function validateAffiliateInput(
  body: unknown,
  product: AffiliateProduct,
): AffiliateInput {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Configuração inválida');
  const row = body as Record<string, unknown>;
  if (!Number.isSafeInteger(row.version) || (row.version as number) < 0)
    throw new BadRequestException('Versão inválida');
  const def = row.defaultPercentageBps ?? null;
  if (def !== null && !validPercentage(def))
    throw new BadRequestException('Percentual global inválido');
  const renewals = row.commissionOnRenewals ?? null;
  if (renewals !== null && typeof renewals !== 'boolean')
    throw new BadRequestException('Opção de renovação inválida');
  if (product === 'plataformas' && renewals === null)
    throw new BadRequestException(
      'Opção de renovação obrigatória na plataforma',
    );
  const linkBaseUrls: string[] = [];
  const links = row.linkBaseUrls ?? [];
  if (!Array.isArray(links) || links.length > 10)
    throw new BadRequestException('Links base inválidos');
  if (links.length && product !== 'plataformas')
    throw new BadRequestException('Link base só existe na plataforma');
  for (const link of links) {
    if (typeof link !== 'string' || link.length > 300)
      throw new BadRequestException('Link base inválido');
    let url: URL;
    try {
      url = new URL(link.trim());
    } catch {
      throw new BadRequestException('Link base inválido');
    }
    if (url.protocol !== 'https:' || url.username || url.password)
      throw new BadRequestException('Link base deve usar HTTPS');
    if (linkBaseUrls.includes(url.toString()))
      throw new BadRequestException('Link base duplicado');
    linkBaseUrls.push(url.toString());
  }
  if (!Array.isArray(row.affiliates) || row.affiliates.length > 200)
    throw new BadRequestException('Configuração inválida');
  const seen = new Set<string>();
  const affiliates = row.affiliates.map((entry) => {
    const a = entry as { email?: unknown; percentageBps?: unknown };
    const pct = a?.percentageBps ?? null;
    if (
      !a ||
      typeof a.email !== 'string' ||
      (pct !== null && !validPercentage(pct))
    )
      throw new BadRequestException('Afiliado inválido');
    const email = a.email.trim().toLowerCase();
    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      seen.has(email)
    )
      throw new BadRequestException('E-mail inválido ou duplicado');
    seen.add(email);
    return { email, percentageBps: pct as number | null };
  });
  for (const a of affiliates)
    if (a.percentageBps === null && def === null && product === 'plataformas')
      throw new BadRequestException(
        'Afiliado sem percentual próprio exige percentual global',
      );
  return {
    version: row.version as number,
    defaultPercentageBps: def as number | null,
    commissionOnRenewals: renewals as boolean | null,
    linkBaseUrls,
    affiliates,
  };
}

/**
 * Percentage of one person: person in the offer, offer default, person in the platform,
 * platform default. Platform and offer lists add up; the offer level wins for the same person.
 * An open member of the platform is on no list and earns only the offer default, so offers
 * without one stay closed to them.
 */
export function effectivePercentage(
  userId: string,
  offer: AffiliateConfig | null,
  platform: AffiliateConfig | null,
  openMember = false,
): { percentageBps: number; level: 'offer' | 'platform' } | null {
  const inOffer = offer?.affiliates.find((a) => a.userId === userId);
  const inPlatform = platform?.affiliates.find((a) => a.userId === userId);
  if (!inOffer && !inPlatform)
    return openMember && offer?.defaultPercentageBps != null
      ? { percentageBps: offer.defaultPercentageBps, level: 'offer' }
      : null;
  if (inOffer?.percentageBps != null)
    return { percentageBps: inOffer.percentageBps, level: 'offer' };
  if (offer?.defaultPercentageBps != null)
    return { percentageBps: offer.defaultPercentageBps, level: 'offer' };
  if (inPlatform?.percentageBps != null)
    return { percentageBps: inPlatform.percentageBps, level: 'platform' };
  if (platform?.defaultPercentageBps != null)
    return { percentageBps: platform.defaultPercentageBps, level: 'platform' };
  return null;
}

/** Offer option wins when set; otherwise the platform's, which defaults to every renewal. */
export function effectiveRenewals(
  offer: AffiliateConfig | null,
  platform: AffiliateConfig | null,
): boolean {
  return offer?.commissionOnRenewals ?? platform?.commissionOnRenewals ?? true;
}

/** Level a snapshot's coproduction came from: the offer's own agreement, else the platform's. */
function coproducerLevel(snapshot: Snapshot): 'offer' | 'platform' {
  return snapshot.product === 'ofertas' && !snapshot.source
    ? 'offer'
    : 'platform';
}

/**
 * One person never gets two shares of the same sale. When the affiliate is also a coproducer
 * the most specific level wins (offer over platform); on a tie the coproducer wins and the
 * affiliate entry is dropped. When the affiliate wins, the coproducer leaves the snapshot.
 */
export function dedupOverlap(
  snapshot: Snapshot | null,
  affiliate: {
    userId: string;
    percentageBps: number;
    level: 'offer' | 'platform';
  },
): {
  snapshot: Snapshot | null;
  keepAffiliate: boolean;
  deduplication?: Deduplication;
} {
  const co = snapshot?.participants.find((p) => p.userId === affiliate.userId);
  if (!snapshot || !co) return { snapshot, keepAffiliate: true };
  const level = coproducerLevel(snapshot);
  const affiliateWins = affiliate.level === 'offer' && level === 'platform';
  const deduplication: Deduplication = {
    discarded: affiliateWins ? 'coproducer' : 'affiliate',
    coproducerLevel: level,
    affiliateLevel: affiliate.level,
    discardedPercentageBps: affiliateWins
      ? co.percentageBps
      : affiliate.percentageBps,
  };
  return {
    snapshot: {
      ...snapshot,
      participants: affiliateWins
        ? snapshot.participants.filter((p) => p.userId !== affiliate.userId)
        : snapshot.participants,
      deduplication,
    },
    keepAffiliate: affiliateWins,
    deduplication,
  };
}

/**
 * Worst total any sale of this scope pair can carry over the net, after deduplication: for each
 * listed person the sale where that person is the affiliate (counted once, whichever entry
 * wins), compared with the coproduction alone. One code names one person, so only one
 * affiliate is ever on a sale.
 */
export function worstCaseBps(
  offer: AffiliateConfig | null,
  platform: AffiliateConfig | null,
  snapshot: Snapshot | null,
  /** The platform has open members: anyone may earn the offer default. */
  openMembers = false,
): number {
  const total = (s: Snapshot | null) =>
    (s?.participants ?? []).reduce((sum, p) => sum + p.percentageBps, 0);
  let worst =
    total(snapshot) + (openMembers ? (offer?.defaultPercentageBps ?? 0) : 0);
  const ids = new Set([
    ...(offer?.affiliates ?? []).map((a) => a.userId),
    ...(platform?.affiliates ?? []).map((a) => a.userId),
  ]);
  for (const userId of ids) {
    const effective = effectivePercentage(userId, offer, platform);
    if (!effective) continue;
    const d = dedupOverlap(snapshot, { userId, ...effective });
    worst = Math.max(
      worst,
      total(d.snapshot) + (d.keepAffiliate ? effective.percentageBps : 0),
    );
  }
  return worst;
}

export function generateAffiliateCode(random: (n: number) => Buffer): string {
  return random(6).toString('base64url');
}
