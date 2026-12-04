import { saleCostBreakdown } from '../../modules/sale-costs/sale-costs';
import { canonicalTransactionPlatformTag } from '../../modules/platform-core/transaction-platform';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, PaymentMethod, type Acquirer } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import { platformBalanceRules } from '../../modules/platform-core/platform-balance.adapter';
import {
  coproductionBuyerKeys,
  coproductionTotals,
  sharedProductIds,
} from '../../modules/coproduction/coproduction-view';
import {
  affiliatePlatformIds,
  affiliateTotals,
  hasAffiliateHistory,
  ownerAffiliateTotals,
} from '../../modules/affiliate/affiliate-view';
import {
  ownedReportSource,
  reportUnattributedSource,
} from './owned-report-source';
import {
  walletBalanceByPlatform,
  walletBalanceReport,
  walletBalanceTotals,
  walletBalanceUsersOfPlatform,
} from './wallet-balance-report';
import { PlatformAttributedBalance } from '../../modules/platform-core/platform-attributed-balance';

type Filters = {
  platform?: string;
  startDate?: string;
  endDate?: string;
  paymentMethod?: string;
  page?: string;
  pageSize?: string;
  search?: string;
};
type Database = Prisma.TransactionClient;
type Scope = {
  id: string;
  tag: string;
  name: string;
  ownerUserId: string;
  isActive: boolean;
}[];
const platformSelect = {
  id: true,
  tag: true,
  name: true,
  ownerUserId: true,
  isActive: true,
} as const;
/** `platform` accepts one tag or a comma-separated list of tags. */
const platformTags = (value?: string) =>
  value === undefined ? [] : value.split(',').map((tag) => tag.trim());
function validateFilters(filters: Filters) {
  for (const key of [
    'platform',
    'startDate',
    'endDate',
    'paymentMethod',
    'page',
    'pageSize',
    'search',
  ] as const) {
    if (filters[key] !== undefined && typeof filters[key] !== 'string')
      throw new BadRequestException('Filtro inválido');
  }
  if (
    filters.platform !== undefined &&
    (platformTags(filters.platform).length > 50 ||
      !platformTags(filters.platform).every((tag) =>
        /^[A-Za-z][A-Za-z0-9_-]{1,49}$/.test(tag),
      ))
  )
    throw new BadRequestException('Plataforma inválida');
}
export function reportPagination(filters: Filters, defaultSize = 20) {
  validateFilters(filters);
  const parse = (value: string | undefined, fallback: number) => {
    if (value === undefined) return fallback;
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw new BadRequestException('Paginação inválida');
    return Number(value);
  };
  const page = parse(filters.page, 1),
    pageSize = parse(filters.pageSize, defaultSize);
  if (pageSize > 100 || !Number.isSafeInteger((page - 1) * pageSize))
    throw new BadRequestException('Paginação inválida');
  return { page, pageSize, skip: (page - 1) * pageSize };
}
export function reportPeriod(filters: Filters) {
  validateFilters(filters);
  for (const value of [filters.startDate, filters.endDate]) {
    if (
      value !== undefined &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value)
    )
      throw new BadRequestException('Data inválida');
  }
  if (
    filters.startDate &&
    filters.endDate &&
    filters.startDate > filters.endDate
  )
    throw new BadRequestException('Intervalo inválido');
  if (
    filters.paymentMethod &&
    !Object.values(PaymentMethod).includes(
      filters.paymentMethod as PaymentMethod,
    )
  )
    throw new BadRequestException('Método inválido');
  return {
    start: filters.startDate
      ? new Date(`${filters.startDate}T00:00:00-03:00`)
      : undefined,
    end: filters.endDate
      ? new Date(
          new Date(`${filters.endDate}T00:00:00-03:00`).getTime() + 86400000,
        )
      : undefined,
  };
}
const cents = (amount: Prisma.Decimal | number | string | null) => {
  const result = new Prisma.Decimal(amount ?? 0)
    .mul(100)
    .toDecimalPlaces(0)
    .toNumber();
  if (!Number.isSafeInteger(result))
    throw new BadRequestException('Valor fora do limite');
  return result;
};

@Injectable()
export class OwnedPlatformReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private snapshot<T>(read: (db: Database) => Promise<T>) {
    return this.prisma.$transaction(read, {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30000,
    });
  }

  private async actor(db: Database, user: JwtPayload) {
    if (!user || user.authMode === 'integration')
      throw new ForbiddenException('Exige sessão de usuário');
    const actor = await db.user.findUnique({
      where: { id: user.sub },
      select: { id: true, role: true, isActive: true, isPurged: true },
    });
    if (!actor?.isActive || actor.isPurged)
      throw new UnauthorizedException('Conta inativa');
    return actor;
  }

  private async scope(
    db: Database,
    user: JwtPayload,
    tag?: string,
    allowParticipant = false,
  ) {
    const actor = await this.actor(db, user);
    const tags = platformTags(tag);
    const many = tags.length > 1;
    const canonical = tags.map((item) => canonicalTransactionPlatformTag(item));
    const normalized = many ? undefined : canonical[0];
    const platforms = await db.platform.findMany({
      where: {
        ...(actor.role === 'ADMIN' ? {} : { ownerUserId: actor.id }),
        ...(many
          ? { tag: { in: canonical.filter((item): item is string => !!item) } }
          : normalized
            ? { tag: normalized }
            : {}),
      },
      select: platformSelect,
    });
    if (many && (platforms.length === 0 || canonical.some((item) => !item)))
      throw new ForbiddenException('Plataforma indisponível para esta conta');
    if (tag && !many && platforms.length === 0) {
      if (!normalized)
        throw new ForbiddenException('Plataforma indisponível para esta conta');
      const shared =
        allowParticipant && actor.role !== 'ADMIN'
          ? await sharedProductIds(db, 'plataformas', actor.id)
          : [];
      const affiliated =
        allowParticipant && actor.role !== 'ADMIN'
          ? await affiliatePlatformIds(db, actor.id)
          : [];
      const participant =
        shared.length || affiliated.length
          ? await db.platform.findFirst({
              where: {
                id: { in: [...shared, ...affiliated] },
                tag: normalized,
              },
              select: { id: true },
            })
          : null;
      const historical =
        allowParticipant && actor.role !== 'ADMIN'
          ? await db.$queryRaw<{ count: bigint }[]>(
              Prisma.sql`SELECT count(*) AS count FROM "CoproductionAllocation" a JOIN "Transaction" t ON t.id = a."transactionId" WHERE a."userId" = ${actor.id} AND t."userId" <> ${actor.id} AND t."platformTag" = ${normalized}`,
            )
          : [];
      const affiliateHistory =
        allowParticipant && actor.role !== 'ADMIN'
          ? await hasAffiliateHistory(db, actor.id, normalized)
          : false;
      if (
        !participant &&
        !Number(historical[0]?.count ?? 0) &&
        !affiliateHistory
      )
        throw new ForbiddenException('Plataforma indisponível para esta conta');
    }
    return platforms;
  }

  private alphabetic(value: Prisma.Sql) {
    return Prisma.sql`translate(lower(${value}), 'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäåéèêëíìîïóòôõöúùûüçñ', 'aaaaaaeeeeiiiiooooouuuucnaaaaaaeeeeiiiiooooouuuucn')`;
  }

  private async catalogPage(
    db: Database,
    ownerId: string | undefined,
    filters: Filters,
    defaultSize = 20,
  ) {
    const { page, pageSize, skip } = reportPagination(filters, defaultSize);
    const search = filters.search?.trim();
    if ((search?.length ?? 0) > 100)
      throw new BadRequestException('Pesquisa muito longa');
    const source = Prisma.sql`FROM "Platform" p JOIN "User" u ON u.id = p."ownerUserId"
      WHERE ${ownerId ? Prisma.sql`p."ownerUserId" = ${ownerId}` : Prisma.sql`true`}
      ${search ? Prisma.sql`AND strpos(${this.alphabetic(Prisma.sql`p.name || ' ' || p.tag`)}, ${this.alphabetic(Prisma.sql`${search}::text`)}) > 0` : Prisma.empty}`;
    const [data, counts] = await Promise.all([
      db.$queryRaw<
        (Scope[number] & {
          acquirer: Acquirer;
          ownerName: string;
          ownerEmail: string;
        })[]
      >(Prisma.sql`
        SELECT p.id, p.tag, p.name, p."isActive", p."ownerUserId", p.acquirer, u.name AS "ownerName", u.email AS "ownerEmail" ${source}
        ORDER BY ${this.alphabetic(Prisma.sql`p.name`)} ASC, p.tag ASC LIMIT ${pageSize} OFFSET ${skip}`),
      db.$queryRaw<{ total: bigint }[]>(
        Prisma.sql`SELECT count(*) AS total ${source}`,
      ),
    ]);
    return { data, total: Number(counts[0].total), page, pageSize };
  }

  async catalog(user: JwtPayload, filters: Filters) {
    reportPagination(filters);
    return this.snapshot(async (db) => {
      const actor = await this.actor(db, user);
      const result = await this.catalogPage(
        db,
        actor.role === 'ADMIN' ? undefined : actor.id,
        filters,
      );
      return {
        ...result,
        data: result.data.map(({ id, tag, name, isActive }) => ({
          id,
          tag,
          name,
          isActive,
        })),
      };
    });
  }

  private transactions(scope: Scope, filters: Filters) {
    return ownedReportSource(scope, {
      ...reportPeriod(filters),
      paymentMethod: filters.paymentMethod,
    });
  }

  private async withdrawals(db: Database, scope: Scope, filters: Filters) {
    const { start, end } = reportPeriod(filters);
    return db.withdrawRequest.findMany({
      where: {
        OR: scope.map((p) => ({
          userId: p.ownerUserId,
          platform: {
            in: platformBalanceRules(p.tag).withdrawalPlatforms,
            mode: 'insensitive' as const,
          },
        })),
        ...(scope.length ? {} : { id: { in: [] } }),
        ...(start || end
          ? {
              createdAt: {
                ...(start ? { gte: start } : {}),
                ...(end ? { lt: end } : {}),
              },
            }
          : {}),
      },
      select: { status: true, grossAmount: true, fee: true },
    });
  }

  private async attributionGaps(db: Database, scope: Scope, filters: Filters) {
    const { start, end } = reportPeriod(filters);
    const owners = [...new Set(scope.map((p) => p.ownerUserId))];
    const rows = await db.$queryRaw<{ count: bigint }[]>(
      reportUnattributedSource(scope, {
        start,
        end,
        paymentMethod: filters.paymentMethod,
      }),
    );
    const withdrawals = await db.withdrawRequest.count({
      where: {
        userId: { in: owners },
        platform: null,
        ...(start || end
          ? {
              createdAt: {
                ...(start ? { gte: start } : {}),
                ...(end ? { lt: end } : {}),
              },
            }
          : {}),
      },
    });
    return Number(rows[0].count) + withdrawals;
  }

  async summary(user: JwtPayload, filters: Filters) {
    reportPeriod(filters);
    return this.snapshot(async (db) => {
      const scope = await this.scope(db, user, filters.platform, true);
      const actor = await this.actor(db, user);
      const range = reportPeriod(filters);
      const coproductionRange = {
        start: range.start,
        end: range.end ? new Date(range.end.getTime() - 1) : undefined,
        platform: filters.platform,
        paymentMethod: filters.paymentMethod,
      };
      const coproducao =
        actor.role === 'ADMIN'
          ? undefined
          : await coproductionTotals(db, actor.id, coproductionRange);
      const [rows, withdrawals, gaps] = await Promise.all([
        db.$queryRaw<
          {
            count: bigint;
            gross: Prisma.Decimal;
            fees: Prisma.Decimal;
            net: Prisma.Decimal;
            refunds: Prisma.Decimal;
            refundCount: bigint;
            partialRefunded: Prisma.Decimal;
            partialRefundCount: bigint;
            missing: bigint;
            customers: bigint;
            interest: Prisma.Decimal;
            unknownInterest: bigint;
            refunded: Prisma.Decimal;
            refundedCount: bigint;
            chargebacks: Prisma.Decimal;
            chargebackCount: bigint;
            pending: Prisma.Decimal;
            pendingCount: bigint;
            failed: Prisma.Decimal;
            failedCount: bigint;
            maquinetaCount: bigint;
            maquinetaGross: Prisma.Decimal;
          }[]
        >(Prisma.sql`
          SELECT count(*) FILTER (WHERE status = 'COMPLETED') AS count,
          count(*) FILTER (WHERE status = 'COMPLETED' AND (strpos(lower(coalesce(description, '')), '[origem:maquineta]') > 0 OR strpos(lower(coalesce(description, '')), 'terminal:') > 0 OR strpos(lower(coalesce(description, '')), 'maquineta') > 0)) AS "maquinetaCount",
          coalesce(sum(amount) FILTER (WHERE status = 'COMPLETED' AND (strpos(lower(coalesce(description, '')), '[origem:maquineta]') > 0 OR strpos(lower(coalesce(description, '')), 'terminal:') > 0 OR strpos(lower(coalesce(description, '')), 'maquineta') > 0)), 0) AS "maquinetaGross",
          count(DISTINCT "customerKey") FILTER (WHERE status = 'COMPLETED') AS customers,
          coalesce(sum(interest) FILTER (WHERE status = 'COMPLETED'), 0) AS interest,
          count(*) FILTER (WHERE status = 'COMPLETED' AND interest IS NULL) AS "unknownInterest",
          coalesce(sum("netAmount") FILTER (WHERE status = 'REFUNDED'), 0) AS refunded,
          count(*) FILTER (WHERE status = 'REFUNDED') AS "refundedCount",
          coalesce(sum("netAmount") FILTER (WHERE status = 'CHARGEBACK'), 0) AS chargebacks,
          count(*) FILTER (WHERE status = 'CHARGEBACK') AS "chargebackCount",
          coalesce(sum(amount) FILTER (WHERE status = 'PENDING'), 0) AS pending,
          count(*) FILTER (WHERE status = 'PENDING') AS "pendingCount",
          coalesce(sum(amount) FILTER (WHERE status = 'FAILED'), 0) AS failed,
          count(*) FILTER (WHERE status = 'FAILED') AS "failedCount",
          coalesce(sum(amount) FILTER (WHERE status = 'COMPLETED'), 0) AS gross,
          coalesce(sum("totalFee") FILTER (WHERE status = 'COMPLETED'), 0) AS fees,
          coalesce(sum("netAmount" - "refundedNetAmount") FILTER (WHERE status = 'COMPLETED'), 0) AS net,
          coalesce(sum("refundedNetAmount") FILTER (WHERE status = 'COMPLETED' AND "refundedNetAmount" > 0), 0) AS "partialRefunded",
          count(*) FILTER (WHERE status = 'COMPLETED' AND "refundedNetAmount" > 0) AS "partialRefundCount",
          coalesce(sum("netAmount") FILTER (WHERE status IN ('REFUNDED', 'CHARGEBACK')), 0)
            + coalesce(sum("refundedNetAmount") FILTER (WHERE status = 'COMPLETED' AND "refundedNetAmount" > 0), 0) AS refunds,
          count(*) FILTER (WHERE status IN ('REFUNDED', 'CHARGEBACK') OR (status = 'COMPLETED' AND "refundedNetAmount" > 0)) AS "refundCount",
          count(*) FILTER (WHERE "netAmount" IS NULL AND status IN ('COMPLETED', 'REFUNDED', 'CHARGEBACK')) AS missing
          FROM (${this.transactions(scope, filters)}) scoped`),
        this.withdrawals(db, scope, filters),
        this.attributionGaps(db, scope, filters),
      ]);
      // Seller costs of approved sales (offer + platform-reported); they only reduce net profit.
      const saleCosts = await saleCostBreakdown(
        db,
        Prisma.sql`SELECT id FROM (${this.transactions(scope, filters)}) scoped WHERE status = 'COMPLETED'`,
      );
      const afiliacao =
        actor.role === 'ADMIN'
          ? undefined
          : await affiliateTotals(db, actor.id, coproductionRange);
      const afiliados = await ownerAffiliateTotals(
        db,
        this.transactions(scope, filters),
      );
      const row = rows[0];
      // Buyers are unique across own and coproduction sales: count the CPF union.
      const customers = coproducao?.creditedCount
        ? Number(
            (
              await db.$queryRaw<{ customers: bigint }[]>(Prisma.sql`
                SELECT count(*) AS customers FROM (
                  SELECT "customerKey" FROM (${this.transactions(scope, filters)}) scoped
                  WHERE status = 'COMPLETED' AND "customerKey" IS NOT NULL
                  UNION ${coproductionBuyerKeys(actor.id, coproductionRange)}
                ) buyers WHERE "customerKey" IS NOT NULL`)
            )[0].customers,
          )
        : Number(row.customers ?? 0);
      const sum = (statuses: string[]) =>
        withdrawals
          .filter((w) => statuses.includes(w.status))
          .reduce((s, w) => s.plus(w.grossAmount), new Prisma.Decimal(0));
      return {
        unit: 'cents' as const,
        platformsCount: scope.length,
        participationOnly: Boolean(
          filters.platform && !scope.length && actor.role !== 'ADMIN',
        ),
        coproducao,
        afiliacao,
        afiliados,
        summary: {
          salesCount: Number(row.count),
          grossCents: cents(row.gross),
          feesCents: cents(row.fees),
          netCents: cents(row.net),
          maquinetaCount: Number(row.maquinetaCount),
          maquinetaGrossCents: cents(row.maquinetaGross),
          refundsCents: cents(row.refunds),
          refundsCount: Number(row.refundCount),
          partialRefundedCents: cents(row.partialRefunded),
          partialRefundedCount: Number(row.partialRefundCount ?? 0),
          customersCount: customers,
          interestCents: cents(row.interest),
          missingInterestSnapshots: Number(row.unknownInterest ?? 0),
          refundedCents: cents(row.refunded),
          refundedCount: Number(row.refundedCount ?? 0),
          chargebacksCents: cents(row.chargebacks),
          chargebacksCount: Number(row.chargebackCount ?? 0),
          pendingSalesCents: cents(row.pending),
          pendingSalesCount: Number(row.pendingCount ?? 0),
          failedSalesCents: cents(row.failed),
          failedSalesCount: Number(row.failedCount ?? 0),
          withdrawalFeesCents: cents(
            withdrawals
              .filter((w) => ['APPROVED', 'COMPLETED'].includes(w.status))
              .reduce((total, w) => total.plus(w.fee), new Prisma.Decimal(0)),
          ),
          withdrawalsCents: cents(sum(['APPROVED', 'COMPLETED'])),
          pendingWithdrawalsCents: cents(sum(['PENDING'])),
          saleCosts,
          missingNetSnapshots: Number(row.missing),
          unattributedEntries: gaps,
          historicalAttributionComplete:
            Number(row.missing) === 0 && gaps === 0,
        },
      };
    });
  }

  async series(
    user: JwtPayload,
    filters: Filters,
    group: 'monthly' | 'status' | 'method',
  ) {
    reportPeriod(filters);
    return this.snapshot(async (db) => {
      const scope = await this.scope(db, user, filters.platform);
      const key =
        group === 'monthly'
          ? Prisma.sql`to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')`
          : group === 'status'
            ? Prisma.sql`status::text`
            : Prisma.sql`"paymentMethod"::text`;
      const rows = await db.$queryRaw<
        {
          key: string;
          count: bigint;
          gross: Prisma.Decimal;
          net: Prisma.Decimal;
          fees: Prisma.Decimal;
          interest: Prisma.Decimal;
          unknownInterest: bigint;
        }[]
      >(Prisma.sql`
        SELECT ${key} AS key, count(*) AS count, sum(amount) AS gross, sum(CASE WHEN status = 'COMPLETED' THEN "netAmount" - "refundedNetAmount" ELSE "netAmount" END) AS net, sum("totalFee") AS fees, sum(interest) AS interest, count(*) FILTER (WHERE interest IS NULL) AS "unknownInterest"
        FROM (${this.transactions(scope, filters)}) scoped ${group === 'status' ? Prisma.empty : Prisma.sql`WHERE status = 'COMPLETED'`}
        GROUP BY 1 ORDER BY 1`);
      return {
        unit: 'cents' as const,
        data: rows.map((r) => ({
          key: r.key,
          count: Number(r.count),
          grossCents: cents(r.gross),
          netCents: cents(r.net),
          feesCents: cents(r.fees),
          interestCents: cents(r.interest),
        })),
      };
    });
  }

  async transactionDetails(user: JwtPayload, filters: Filters) {
    reportPeriod(filters);
    const { page, pageSize, skip } = reportPagination(filters);
    return this.snapshot(async (db) => {
      const scope = await this.scope(db, user, filters.platform);
      const source = this.transactions(scope, filters);
      const [rows, counts] = await Promise.all([
        db.$queryRaw<
          {
            id: string;
            platformTag: string;
            createdAt: Date;
            status: string;
            paymentMethod: PaymentMethod;
            amount: Prisma.Decimal;
            totalFee: Prisma.Decimal;
            netAmount: Prisma.Decimal | null;
            refundedAmount: Prisma.Decimal;
            description: string | null;
            customerName: string | null;
          }[]
        >(Prisma.sql`
          SELECT id, "platformTag", "createdAt", status, "paymentMethod", amount, "totalFee", "netAmount", "refundedAmount", description, "customerName" FROM (${source}) scoped ORDER BY "createdAt" DESC, id ASC LIMIT ${pageSize} OFFSET ${skip}`),
        db.$queryRaw<{ total: bigint }[]>(
          Prisma.sql`SELECT count(*) AS total FROM (${source}) scoped`,
        ),
      ]);
      return {
        unit: 'cents' as const,
        data: rows.map((r) => ({
          id: r.id,
          platformTag: r.platformTag,
          createdAt: r.createdAt,
          status: r.status,
          paymentMethod: r.paymentMethod,
          description: r.description,
          customerName: r.customerName,
          grossCents: cents(r.amount),
          feesCents: cents(r.totalFee),
          netCents: r.netAmount === null ? null : cents(r.netAmount),
          refundedCents: cents(r.refundedAmount),
        })),
        total: Number(counts[0].total),
        page,
        pageSize,
      };
    });
  }

  async balances(user: JwtPayload, filters: Filters) {
    return this.balanceRows(user, filters, true);
  }

  /** Same projection, limited to the platforms owned by the authenticated user. */
  async ownBalances(user: JwtPayload, filters: Filters) {
    return this.balanceRows(user, filters, false);
  }

  private async balanceRows(
    user: JwtPayload,
    filters: Filters,
    adminOnly: boolean,
  ) {
    reportPagination(filters, 12);
    const range =
      filters.startDate || filters.endDate ? reportPeriod(filters) : undefined;
    return this.snapshot(async (db) => {
      const actor = await this.actor(db, user);
      if (adminOnly && actor.role !== 'ADMIN')
        throw new ForbiddenException('Exige administrador');
      const catalog = await this.catalogPage(
        db,
        adminOnly ? undefined : actor.id,
        filters,
        12,
      );
      const reader = new PlatformAttributedBalance(this.prisma);
      const data = [];
      for (const p of catalog.data) {
        const context = {
          id: p.id,
          tag: p.tag,
          ownerUserId: p.ownerUserId,
          acquirer: p.acquirer,
        };
        const balance = await reader.readSnapshot(db, context, true);
        // Balance is always current; only the movements follow the requested period.
        const period = range
          ? await reader.readSnapshot(db, context, true, undefined, range)
          : balance;
        data.push({
          id: p.id,
          tag: p.tag,
          name: p.name,
          isActive: p.isActive,
          owner: { id: p.ownerUserId, name: p.ownerName, email: p.ownerEmail },
          ...balance,
          periodEarnedCents: period.earnedCents,
          periodWithdrawnGrossCents: period.withdrawnGrossCents,
        });
      }
      return { unit: 'cents' as const, ...catalog, data };
    });
  }

  /** Wallet-first balances per person (administrators see everybody, others only themselves). */
  async walletBalances(user: JwtPayload, filters: Filters, admin: boolean) {
    const pagination = reportPagination(filters, 12);
    const range = reportPeriod(filters);
    const search = filters.search?.trim();
    if ((search?.length ?? 0) > 100)
      throw new BadRequestException('Pesquisa muito longa');
    return this.snapshot(async (db) => {
      const actor = await this.actor(db, user);
      if (admin && actor.role !== 'ADMIN')
        throw new ForbiddenException('Exige administrador');
      return walletBalanceReport(db, {
        onlyUserId: admin ? undefined : actor.id,
        search,
        alphabetic: (value) => this.alphabetic(value),
        pagination,
        range,
      });
    });
  }

  /** Totals of the same population: received and withdrawn follow the period, search is ignored. */
  async walletBalanceTotals(
    user: JwtPayload,
    filters: Filters,
    admin: boolean,
  ) {
    const range = reportPeriod(filters);
    return this.snapshot(async (db) => {
      const actor = await this.actor(db, user);
      if (admin && actor.role !== 'ADMIN')
        throw new ForbiddenException('Exige administrador');
      return walletBalanceTotals(db, admin ? undefined : actor.id, range);
    });
  }

  /** Platform-first balances (administrators only); `key` lists the users of one platform. */
  async platformWalletBalances(
    user: JwtPayload,
    filters: Filters,
    key?: string,
  ) {
    const pagination = reportPagination(filters, 12);
    const range = reportPeriod(filters);
    const search = filters.search?.trim();
    if ((search?.length ?? 0) > 100)
      throw new BadRequestException('Pesquisa muito longa');
    return this.snapshot(async (db) => {
      const actor = await this.actor(db, user);
      if (actor.role !== 'ADMIN')
        throw new ForbiddenException('Exige administrador');
      return key
        ? walletBalanceUsersOfPlatform(db, { key, pagination, range })
        : walletBalanceByPlatform(db, {
            search,
            alphabetic: (value) => this.alphabetic(value),
            pagination,
            range,
          });
    });
  }
}
