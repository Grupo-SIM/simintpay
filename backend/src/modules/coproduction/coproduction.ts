import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AffiliateSnapshot, Deduplication } from '../affiliate/affiliate';
import type { MarginAffiliateSnapshot } from '../affiliate/margin-affiliate';

export const productTables = {
  plataformas: 'Platform',
  ofertas: 'Offer',
} as const;
export type Product = keyof typeof productTables;
/**
 * Product keys old clients still send. Every legacy product is an offer with the same id, so they
 * resolve to `ofertas`; there is no table behind them anymore.
 */
export const legacyProductAliases = [
  'links-pagamento',
  'links-assinatura',
  'boletos',
  'planos',
  'planos-pix',
] as const;
export type ProductKey = Product | (typeof legacyProductAliases)[number];
/** Column holding the financial owner: both `Platform` and `Offer` name it `ownerUserId`. */
export function productOwnerColumn(_product: Product): string {
  return 'ownerUserId';
}
/** True for a current product key or a legacy alias. */
export function isProductKey(value: string): boolean {
  return (
    Object.hasOwn(productTables, value) ||
    (legacyProductAliases as readonly string[]).includes(value)
  );
}
/** Resolves a current key or a legacy alias to the product that stores the agreement. */
export function canonicalProduct(product: string): Product {
  return (legacyProductAliases as readonly string[]).includes(product)
    ? 'ofertas'
    : (product as Product);
}
/** SQL expression (alias `p`) of the single platform tag of a product row. */
export function productTagSql(_product: Product): string {
  return 'p."platformTag"';
}
export type Participant = { email: string; percentageBps: number };
export type Agreement = {
  basis: 'NET';
  version: number;
  mode?: 'OWN' | 'INHERIT';
  participants: Participant[];
};
export type Snapshot = {
  basis: 'NET';
  version: number;
  product: Product;
  productId: string;
  ownerUserId: string;
  baseCents?: number;
  source?: { platformId: string; version: number };
  participants: { userId: string; percentageBps: number }[];
  /** Platform/offer affiliate of this sale; paid out of the owner's share, never a participant. */
  affiliate?: AffiliateSnapshot;
  /** Affiliate paid from the SimIntPay margin; independent of the net-based shares above. */
  marginAffiliate?: MarginAffiliateSnapshot;
  /** Fixed coproducers paid from the SimIntPay margin (never from the owner's net). */
  marginParticipants?: { userId: string; percentageBps: number }[];
  /** Audit: the same person was coproducer and affiliate; which entry was dropped. */
  deduplication?: Deduplication;
  /**
   * Cart: one agreement per offer, each over its part of the net (weighted by `amountCents`). The
   * shares above are then empty and `ownerUserId` earns only the lines it owns.
   */
  lines?: SnapshotLine[];
};
export type SnapshotLine = Omit<Snapshot, 'lines' | 'baseCents'> & {
  amountCents: number;
};

/** The sale is paid through allocations (owner included), not by the plain owner credit. */
export const hasAllocations = (snapshot: Snapshot | null): boolean =>
  !!snapshot && (snapshot.participants.length > 0 || !!snapshot.lines?.length);

/** Splits whole cents by weight; the residue goes to the first lines, so nothing is lost. */
export function splitCents(
  total: number,
  weights: readonly number[],
): number[] {
  const sum = weights.reduce((n, w) => n + w, 0);
  if (sum <= 0) throw new BadRequestException('Itens sem valor para rateio');
  const parts = weights.map((w) =>
    Number((BigInt(total) * BigInt(w)) / BigInt(sum)),
  );
  let rest = total - parts.reduce((n, p) => n + p, 0);
  for (let i = 0; rest > 0; i = (i + 1) % parts.length)
    if (weights[i] > 0) {
      parts[i]++;
      rest--;
    }
  return parts;
}

/** Each line with its part of an amount in reais. */
export function lineShares(snapshot: Snapshot, amount: Prisma.Decimal) {
  const lines = snapshot.lines ?? [];
  const parts = splitCents(
    amount.mul(100).toNumber(),
    lines.map((line) => line.amountCents),
  );
  return lines.map((line, i) => ({
    line,
    amount: new Prisma.Decimal(parts[i]).div(100),
  }));
}

/** Adds up what the same person earns on several lines. */
export function sumByUser<T extends { userId: string; amount: Prisma.Decimal }>(
  rows: readonly T[],
): T[] {
  const byUser = new Map<string, T>();
  for (const row of rows) {
    const known = byUser.get(row.userId);
    byUser.set(
      row.userId,
      known ? { ...known, amount: known.amount.add(row.amount) } : row,
    );
  }
  return [...byUser.values()].sort((a, b) => a.userId.localeCompare(b.userId));
}

export function validateAgreement(input: unknown): Agreement {
  if (!input || typeof input !== 'object')
    throw new BadRequestException('Configuração inválida');
  const row = input as Agreement;
  if (row.mode !== undefined && !['OWN', 'INHERIT'].includes(row.mode))
    throw new BadRequestException('Modo de co-produção inválido');
  if (row.mode === 'INHERIT' && row.participants?.length)
    throw new BadRequestException('Herança não permite participantes próprios');
  if (
    row.basis !== 'NET' ||
    !Number.isSafeInteger(row.version) ||
    row.version < 0 ||
    !Array.isArray(row.participants) ||
    row.participants.length > 100
  )
    throw new BadRequestException('Configuração inválida');
  const seen = new Set<string>();
  const participants = row.participants.map((p) => {
    if (
      !p ||
      typeof p.email !== 'string' ||
      !Number.isInteger(p.percentageBps) ||
      p.percentageBps < 1 ||
      p.percentageBps > 10000
    )
      throw new BadRequestException('Participação inválida');
    const email = p.email.trim().toLowerCase();
    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      seen.has(email)
    )
      throw new BadRequestException('E-mail inválido ou duplicado');
    seen.add(email);
    return { email, percentageBps: p.percentageBps };
  });
  if (participants.reduce((total, p) => total + p.percentageBps, 0) > 10000)
    throw new BadRequestException(
      'A soma das participações não pode ultrapassar 100%',
    );
  return {
    basis: 'NET',
    version: row.version,
    ...(row.mode ? { mode: row.mode } : {}),
    participants,
  };
}

/** Floor each beneficiary's share; the owner receives every residual cent. */
export function allocateNet(
  snapshot: Snapshot,
  amount: Prisma.Decimal,
): { userId: string; amount: Prisma.Decimal }[] {
  const cents = amount.mul(100);
  if (!cents.isInteger() || cents.isNegative() || !cents.isFinite())
    throw new BadRequestException('Líquido inválido para co-produção');
  if (snapshot.lines?.length)
    return sumByUser([
      { userId: snapshot.ownerUserId, amount: new Prisma.Decimal(0) },
      ...lineShares(snapshot, amount).flatMap((share) =>
        allocateNet(share.line, share.amount),
      ),
    ]);
  const base = new Prisma.Decimal(snapshot.baseCents ?? cents);
  if (
    !base.isInteger() ||
    base.isNegative() ||
    !base.isFinite() ||
    base.gt(cents)
  )
    throw new BadRequestException('Base inválida para co-produção');
  const rows = snapshot.participants.map((p) => ({
    userId: p.userId,
    amount: base.mul(p.percentageBps).div(10000).floor().div(100),
  }));
  const remaining = rows
    .reduce((net, row) => net.sub(row.amount), amount)
    .sub(affiliateAmount(snapshot, amount));
  return [{ userId: snapshot.ownerUserId, amount: remaining }, ...rows].sort(
    (a, b) => a.userId.localeCompare(b.userId),
  );
}

/** Affiliate commission over the same net base as the participants; floored to the cent. */
export function affiliateAmount(
  snapshot: Snapshot,
  amount: Prisma.Decimal,
): Prisma.Decimal {
  if (snapshot.lines?.length)
    return lineShares(snapshot, amount).reduce(
      (sum, share) => sum.add(affiliateAmount(share.line, share.amount)),
      new Prisma.Decimal(0),
    );
  if (!snapshot.affiliate) return new Prisma.Decimal(0);
  const cents = amount.mul(100);
  const base = new Prisma.Decimal(snapshot.baseCents ?? cents);
  return base.mul(snapshot.affiliate.percentageBps).div(10000).floor().div(100);
}

/** Commission of each affiliate of the sale; a cart may have one per line. */
export function affiliateShares(snapshot: Snapshot, amount: Prisma.Decimal) {
  const parts = snapshot.lines?.length
    ? lineShares(snapshot, amount)
    : [{ line: snapshot, amount }];
  return parts.flatMap(({ line, amount: net }) =>
    line.affiliate
      ? [
          {
            userId: line.affiliate.userId,
            code: line.affiliate.code,
            name: line.affiliate.name,
            productId: line.productId,
            platformId: line.affiliate.platformId,
            isRenewal: !!line.affiliate.isRenewal,
            amount: affiliateAmount(line, net),
          },
        ]
      : [],
  );
}

export function snapshotFrom(
  value: Prisma.JsonValue | null | undefined,
): Snapshot | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('coproduction' in value)
  )
    return null;
  const s = value.coproduction as unknown as Snapshot;
  if (s?.lines !== undefined) {
    if (!Array.isArray(s.lines) || !s.lines.length || s.participants?.length)
      throw new BadRequestException('Snapshot de carrinho inválido');
    for (const line of s.lines) {
      if (!Number.isSafeInteger(line.amountCents) || line.amountCents < 1)
        throw new BadRequestException('Snapshot de carrinho inválido');
      validateSnapshot(line);
    }
  }
  return validateSnapshot(s);
}

function validateSnapshot<T extends Omit<Snapshot, 'lines'>>(s: T): T {
  if (
    !s ||
    s.basis !== 'NET' ||
    !s.ownerUserId ||
    !Array.isArray(s.participants)
  )
    throw new BadRequestException('Snapshot de co-produção inválido');
  if (
    s.baseCents !== undefined &&
    (!Number.isSafeInteger(s.baseCents) || s.baseCents < 0)
  )
    throw new BadRequestException('Base de co-produção inválida');
  const ids = new Set([s.ownerUserId]);
  let total = 0;
  for (const p of s.participants) {
    if (
      !p.userId ||
      ids.has(p.userId) ||
      !Number.isInteger(p.percentageBps) ||
      p.percentageBps < 1 ||
      p.percentageBps > 10000
    )
      throw new BadRequestException('Snapshot de co-produção inválido');
    ids.add(p.userId);
    total += p.percentageBps;
  }
  if (s.affiliate) {
    const a = s.affiliate;
    if (
      !a.userId ||
      a.userId === s.ownerUserId ||
      !Number.isInteger(a.percentageBps) ||
      a.percentageBps < 1 ||
      a.percentageBps > 10000
    )
      throw new BadRequestException('Snapshot de afiliado inválido');
    total += a.percentageBps;
  }
  const marginShares = [
    ...(s.marginParticipants ?? []),
    ...(s.marginAffiliate ? [s.marginAffiliate] : []),
  ];
  const marginIds = new Set<string>();
  let marginTotal = 0;
  for (const m of marginShares) {
    if (
      !m.userId ||
      m.userId === s.ownerUserId ||
      marginIds.has(m.userId) ||
      !Number.isInteger(m.percentageBps) ||
      m.percentageBps < 1 ||
      m.percentageBps > 10000
    )
      throw new BadRequestException('Snapshot SimIntPay inválido');
    marginIds.add(m.userId);
    marginTotal += m.percentageBps;
  }
  if (marginTotal > 10000)
    throw new BadRequestException('Snapshot SimIntPay inválido');
  if (total > 10000)
    throw new BadRequestException('Snapshot de co-produção inválido');
  return s;
}

/** Seller revenue excludes partners, without treating their shares as processing fees. */
export function coproductionOwnerNet(
  value: unknown,
  amount: Prisma.Decimal,
): Prisma.Decimal {
  const agreement = snapshotFrom(value as Prisma.JsonValue);
  return agreement
    ? allocateNet(agreement, amount).find(
        (row) => row.userId === agreement.ownerUserId,
      )!.amount
    : amount;
}
