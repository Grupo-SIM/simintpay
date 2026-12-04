import { BadRequestException } from '@nestjs/common';
import type { Prisma, TransactionStatus } from '@prisma/client';
import type { PrismaService } from '../../infrastructure/database/prisma/prisma.service';

export const MAX_SALE_COSTS = 20;
export const MAX_SALE_COST_NAME = 80;

export type SaleCostInput = { name: string; amountCents: number };
export type SaleCostLine = SaleCostInput & {
  source: 'OFFER' | 'TRANSACTION';
};
export type SaleCostSummary = {
  costs: SaleCostLine[];
  costsCents: number;
  /** Seller net minus the share refunded and minus costs; null while the sale is not settled. */
  netProfitCents: number | null;
};

type CostedTransaction = {
  id: string;
  offerId: string | null;
  createdAt: Date;
  status: TransactionStatus;
  netAmount: Prisma.Decimal | null;
  refundedNetAmount: Prisma.Decimal;
};

const key = (name: string) => name.trim().toLocaleLowerCase('pt-BR');

/** Trims names and rejects empty, duplicated (case-insensitive), negative or too many costs. */
export function normalizeSaleCosts(costs: SaleCostInput[]): SaleCostInput[] {
  if (costs.length > MAX_SALE_COSTS)
    throw new BadRequestException(`No máximo ${MAX_SALE_COSTS} custos`);
  const seen = new Set<string>();
  return costs.map((cost) => {
    const name = cost.name.trim();
    if (!name || name.length > MAX_SALE_COST_NAME)
      throw new BadRequestException(
        `Nome do custo deve ter de 1 a ${MAX_SALE_COST_NAME} caracteres`,
      );
    if (!Number.isSafeInteger(cost.amountCents) || cost.amountCents < 0)
      throw new BadRequestException(`Valor inválido para o custo "${name}"`);
    if (seen.has(key(name)))
      throw new BadRequestException(`Custo "${name}" repetido`);
    seen.add(key(name));
    return { name, amountCents: cost.amountCents };
  });
}

/** Offer costs in force at the sale, with same-named sale costs replacing them; sale-only costs follow. */
export function mergeSaleCosts(
  offerCosts: SaleCostInput[],
  transactionCosts: SaleCostInput[],
): SaleCostLine[] {
  const overrides = new Map(transactionCosts.map((c) => [key(c.name), c]));
  const lines: SaleCostLine[] = offerCosts.map((cost) => {
    const override = overrides.get(key(cost.name));
    if (!override) return { ...cost, source: 'OFFER' };
    overrides.delete(key(cost.name));
    return { ...override, source: 'TRANSACTION' };
  });
  for (const cost of overrides.values())
    lines.push({ ...cost, source: 'TRANSACTION' });
  return lines;
}

const toCents = (value: Prisma.Decimal | null) =>
  value == null ? 0 : Math.round(value.mul(100).toNumber());

export function summarizeSaleCosts(
  transaction: CostedTransaction,
  costs: SaleCostLine[],
): SaleCostSummary {
  const costsCents = costs.reduce((sum, cost) => sum + cost.amountCents, 0);
  return {
    costs,
    costsCents,
    netProfitCents:
      transaction.status === 'COMPLETED'
        ? toCents(transaction.netAmount) -
          toCents(transaction.refundedNetAmount) -
          costsCents
        : null,
  };
}

/** Costs and net profit of each transaction, keyed by id. Two queries regardless of the page size. */
export async function loadSaleCosts(
  prisma: PrismaService,
  transactions: CostedTransaction[],
): Promise<Map<string, SaleCostSummary>> {
  const result = new Map<string, SaleCostSummary>();
  if (!transactions.length) return result;
  const offerIds = [
    ...new Set(transactions.flatMap((t) => (t.offerId ? [t.offerId] : []))),
  ];
  const [offerCosts, transactionCosts] = await Promise.all([
    prisma.offerCost.findMany({
      where: { offerId: { in: offerIds } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.transactionCost.findMany({
      where: { transactionId: { in: transactions.map((t) => t.id) } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  for (const transaction of transactions) {
    const inForce = offerCosts.filter(
      (cost) =>
        cost.offerId === transaction.offerId &&
        cost.createdAt <= transaction.createdAt &&
        (!cost.removedAt || cost.removedAt > transaction.createdAt),
    );
    const own = transactionCosts.filter(
      (cost) => cost.transactionId === transaction.id,
    );
    result.set(
      transaction.id,
      summarizeSaleCosts(transaction, mergeSaleCosts(inForce, own)),
    );
  }
  return result;
}

export async function activeOfferCosts(
  prisma: PrismaService,
  offerId: string,
): Promise<SaleCostInput[]> {
  const rows = await prisma.offerCost.findMany({
    where: { offerId, removedAt: null },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(({ name, amountCents }) => ({ name, amountCents }));
}

const sameSet = (a: SaleCostInput[], b: SaleCostInput[]) =>
  a.length === b.length &&
  a.every(
    (cost, i) =>
      cost.name === b[i].name && cost.amountCents === b[i].amountCents,
  );

/** Replaces the offer's costs from now on; earlier sales keep the ones in force when they were created. */
export async function replaceOfferCosts(
  prisma: PrismaService,
  offerId: string,
  costs: SaleCostInput[],
): Promise<SaleCostInput[]> {
  const next = normalizeSaleCosts(costs);
  return prisma.$transaction(async (db) => {
    const current = await db.offerCost.findMany({
      where: { offerId, removedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (sameSet(current, next)) return next;
    const now = new Date();
    await db.offerCost.updateMany({
      where: { offerId, removedAt: null },
      data: { removedAt: now },
    });
    if (next.length)
      await db.offerCost.createMany({
        data: next.map((cost) => ({ ...cost, offerId, createdAt: now })),
      });
    return next;
  });
}

/** Replaces the costs reported for one sale (idempotent: the body is the full set). */
export async function replaceTransactionCosts(
  prisma: PrismaService,
  transactionId: string,
  costs: SaleCostInput[],
): Promise<SaleCostInput[]> {
  const next = normalizeSaleCosts(costs);
  await prisma.$transaction([
    prisma.transactionCost.deleteMany({ where: { transactionId } }),
    prisma.transactionCost.createMany({
      data: next.map((cost) => ({ ...cost, transactionId })),
    }),
  ]);
  return next;
}
