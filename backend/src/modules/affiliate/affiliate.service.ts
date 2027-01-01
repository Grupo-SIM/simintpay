import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  CoproductionService,
  captureCoproduction,
  parseReceiptFilters,
  type ReceiptFilters,
} from '../coproduction/coproduction.service';
import { productTables } from '../coproduction/coproduction';
import {
  MAX_OFFER_AFFILIATES,
  emptyConfig,
  validateAffiliateInput,
  type AffiliateConfig,
  type AffiliateProduct,
} from './affiliate';
import { assertJointLimit } from './affiliate-limit';
import { platformIdOfOffer, readAffiliateConfig } from './affiliate-capture';
import { ensureAffiliateCode } from './affiliate-code';
import { myParticipation } from './my-participation';

type Tx = Prisma.TransactionClient;
type Scope = {
  ownerId: string;
  /** Platform that owns the codes; null for an offer outside any platform. */
  platformId: string | null;
  platformTag: string | null;
};
type Person = { id: string; name: string; email: string };

@Injectable()
export class AffiliateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly coproduction: CoproductionService,
  ) {}

  accounts(actorId: string, search?: string, page?: string) {
    return this.coproduction.accounts(actorId, search, page);
  }

  /** The session user's own shares and link data on a platform or offer of someone else. */
  mine(actorId: string, product: AffiliateProduct, id: string) {
    return this.prisma.$transaction((tx) =>
      myParticipation(tx, actorId, product, id),
    );
  }

  /** Same security as the coproduction: approved owner or active admin of the product. */
  private async authorize(
    tx: Tx,
    actorId: string,
    product: AffiliateProduct,
    id: string,
  ): Promise<Scope> {
    const table = Prisma.raw(`"${productTables[product]}"`);
    const extra =
      product === 'plataformas'
        ? Prisma.sql`, tag`
        : Prisma.sql`, "platformTag" AS tag`;
    const rows = await tx.$queryRaw<{ userId: string; tag: string | null }[]>(
      Prisma.sql`SELECT "ownerUserId" AS "userId"${extra} FROM ${table} WHERE id = ${id} FOR SHARE`,
    );
    if (!rows.length) throw new NotFoundException('Produto não encontrado');
    const actor = await tx.user.findUnique({ where: { id: actorId } });
    if (
      !actor?.isActive ||
      actor.isPurged ||
      (actor.role !== 'ADMIN' &&
        (actor.clientStatus !== 'APPROVED' || rows[0].userId !== actorId))
    )
      throw new ForbiddenException(
        'Afiliados restritos ao proprietário aprovado ou administrador',
      );
    const platformId =
      product === 'plataformas'
        ? id
        : await platformIdOfOffer(tx, id, rows[0].tag ?? undefined);
    const tag =
      product === 'plataformas'
        ? rows[0].tag
        : platformId
          ? ((
              await tx.$queryRaw<
                { tag: string }[]
              >`SELECT tag FROM "Platform" WHERE id = ${platformId}`
            )[0]?.tag ?? null)
          : null;
    return { ownerId: rows[0].userId, platformId, platformTag: tag };
  }

  private async people(tx: Tx, ids: string[]): Promise<Map<string, Person>> {
    const users = await tx.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true },
    });
    return new Map(users.map((u) => [u.id, u]));
  }

  private async codes(
    tx: Tx,
    platformId: string | null,
    offerId: string | null = null,
  ) {
    if (!platformId) return new Map<string, string>();
    const rows = await tx.$queryRaw<
      { userId: string; code: string }[]
    >`SELECT "userId", code FROM "AffiliateCode" WHERE "platformId" = ${platformId} AND "offerId" IS NOT DISTINCT FROM ${offerId}::text`;
    return new Map(rows.map((r) => [r.userId, r.code]));
  }

  private async present(
    tx: Tx,
    product: AffiliateProduct,
    scope: Scope,
    saved: AffiliateConfig,
    platform: AffiliateConfig | null,
    offerId: string | null = null,
  ) {
    const ids = [
      ...saved.affiliates.map((a) => a.userId),
      ...(platform?.affiliates ?? []).map((a) => a.userId),
    ];
    // Código padrão do dono: vai nos anúncios dele para vencer o último clique, sem comissão.
    const ownerCode = scope.platformId
      ? await ensureAffiliateCode(tx, scope.platformId, scope.ownerId, offerId)
      : null;
    const [people, codes] = await Promise.all([
      this.people(tx, ids),
      this.codes(tx, scope.platformId, offerId),
    ]);
    const person = (id: string) => {
      const p = people.get(id);
      if (!p) throw new ConflictException('Conta de afiliado indisponível');
      return p;
    };
    return {
      data: {
        version: saved.version,
        defaultPercentageBps: saved.defaultPercentageBps,
        commissionOnRenewals: saved.commissionOnRenewals,
        ownerCode,
        ...(product === 'plataformas'
          ? { linkBaseUrls: saved.linkBaseUrls }
          : {}),
        affiliates: saved.affiliates.map((a) => ({
          email: person(a.userId).email,
          name: person(a.userId).name,
          code: codes.get(a.userId) ?? null,
          percentageBps: a.percentageBps,
        })),
        ...(product === 'ofertas'
          ? {
              inherited: {
                defaultPercentageBps: platform?.defaultPercentageBps ?? null,
                commissionOnRenewals: platform?.commissionOnRenewals ?? true,
                affiliates: (platform?.affiliates ?? []).map((a) => ({
                  name: person(a.userId).name,
                  code: codes.get(a.userId) ?? null,
                  percentageBps: a.percentageBps,
                })),
              },
            }
          : {}),
      },
    };
  }

  get(actorId: string, product: AffiliateProduct, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.authorize(tx, actorId, product, id);
      const saved =
        (await readAffiliateConfig(tx, product, id)) ?? emptyConfig(product);
      const platform =
        product === 'ofertas' && scope.platformId
          ? await readAffiliateConfig(tx, 'plataformas', scope.platformId)
          : null;
      return this.present(
        tx,
        product,
        scope,
        saved,
        platform,
        product === 'ofertas' ? id : null,
      );
    });
  }

  async save(
    actorId: string,
    product: AffiliateProduct,
    id: string,
    body: unknown,
  ) {
    const input = validateAffiliateInput(body, product);
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.authorize(tx, actorId, product, id);
      if (!scope.platformId)
        throw new BadRequestException(
          'Afiliados exigem uma oferta vinculada a uma plataforma ativa',
        );
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`affiliate:${scope.platformId}`}, 0))::text`;
      const previous =
        (await readAffiliateConfig(tx, product, id)) ?? emptyConfig(product);
      if (previous.version !== input.version)
        throw new ConflictException(
          'Configuração alterada por outra sessão. Recarregue antes de salvar.',
        );
      const affiliates: AffiliateConfig['affiliates'] = [];
      for (const entry of input.affiliates) {
        const users = await tx.user.findMany({
          where: { email: { equals: entry.email, mode: 'insensitive' } },
          select: {
            id: true,
            isActive: true,
            isPurged: true,
            clientStatus: true,
            role: true,
          },
        });
        const user = users[0];
        if (
          users.length !== 1 ||
          !user.isActive ||
          user.isPurged ||
          user.clientStatus !== 'APPROVED' ||
          user.role !== 'USER'
        )
          throw new BadRequestException(
            'Afiliado deve ter uma conta cliente ativa e aprovada',
          );
        if (
          user.id === scope.ownerId ||
          affiliates.some((a) => a.userId === user.id)
        )
          throw new BadRequestException('Proprietário ou afiliado duplicado');
        affiliates.push({
          userId: user.id,
          percentageBps: entry.percentageBps,
        });
      }
      const next: AffiliateConfig = {
        version: previous.version + 1,
        defaultPercentageBps: input.defaultPercentageBps,
        commissionOnRenewals: input.commissionOnRenewals,
        linkBaseUrls: input.linkBaseUrls,
        affiliates,
      };
      await this.commit(
        tx,
        product,
        id,
        actorId,
        { ...scope, platformId: scope.platformId },
        next,
      );
      const platform =
        product === 'ofertas'
          ? await readAffiliateConfig(tx, 'plataformas', scope.platformId)
          : null;
      return this.present(
        tx,
        product,
        scope,
        next,
        platform,
        product === 'ofertas' ? id : null,
      );
    });
  }

  /** Writes one accepted version (agreement + immutable revision) and enforces the joint limit. */
  private async commit(
    tx: Tx,
    product: AffiliateProduct,
    id: string,
    actorId: string,
    scope: Scope & { platformId: string },
    next: AffiliateConfig,
  ) {
    for (const a of next.affiliates)
      await ensureAffiliateCode(
        tx,
        scope.platformId,
        a.userId,
        product === 'ofertas' ? id : null,
      );
    const list = JSON.stringify(next.affiliates);
    const links = JSON.stringify(next.linkBaseUrls);
    await tx.$executeRaw`INSERT INTO "AffiliateAgreement" (product, "productId", version, "defaultPercentageBps", "commissionOnRenewals", "linkBaseUrls", affiliates, "actorId")
        VALUES (${product}, ${id}, ${next.version}, ${next.defaultPercentageBps}, ${next.commissionOnRenewals}, ${links}::jsonb, ${list}::jsonb, ${actorId})
        ON CONFLICT (product, "productId") DO UPDATE SET version = EXCLUDED.version, "defaultPercentageBps" = EXCLUDED."defaultPercentageBps", "commissionOnRenewals" = EXCLUDED."commissionOnRenewals", "linkBaseUrls" = EXCLUDED."linkBaseUrls", affiliates = EXCLUDED.affiliates, "actorId" = EXCLUDED."actorId", "updatedAt" = now()`;
    await tx.$executeRaw`INSERT INTO "AffiliateAgreementRevision" (product, "productId", version, "defaultPercentageBps", "commissionOnRenewals", "linkBaseUrls", affiliates, "actorId")
        VALUES (${product}, ${id}, ${next.version}, ${next.defaultPercentageBps}, ${next.commissionOnRenewals}, ${links}::jsonb, ${list}::jsonb, ${actorId})`;
    // Joint limit with the coproduction, checked on the state just written; the throw rolls it back.
    await assertJointLimit(tx, captureCoproduction, {
      product,
      id,
      ownerId: scope.ownerId,
      platformId: scope.platformId,
      platformTag: scope.platformTag,
    });
  }

  /**
   * Idempotent "ensure" of one person in the platform's affiliate list, for trusted server-side
   * callers (the Atlas integration). Same rules as the owner's PUT: platform advisory lock,
   * next immutable revision, joint 100% limit; the saved version is read under the lock so no
   * client version is needed. Other entries and settings of the agreement are preserved. A
   * repeat with the same percentage writes nothing.
   */
  async ensureMember(
    platformTag: string,
    userId: string,
    percentageBps: number,
  ): Promise<{ code: string; platformId: string }> {
    if (
      !Number.isInteger(percentageBps) ||
      percentageBps < 1 ||
      percentageBps > 10000
    )
      throw new BadRequestException('Percentual inválido');
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string; ownerUserId: string; tag: string }[]
      >`SELECT id, "ownerUserId", tag FROM "Platform" WHERE tag = ${platformTag} AND "isActive" = true FOR SHARE`;
      if (!rows.length)
        throw new NotFoundException('Plataforma não encontrada');
      const platform = rows[0];
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          isActive: true,
          isPurged: true,
          clientStatus: true,
          role: true,
        },
      });
      if (
        !user?.isActive ||
        user.isPurged ||
        user.clientStatus !== 'APPROVED' ||
        user.role !== 'USER'
      )
        throw new UnprocessableEntityException({
          code: 'AFFILIATE_ACCOUNT_NOT_ELIGIBLE',
          message: 'Afiliado deve ter uma conta cliente ativa e aprovada',
        });
      if (userId === platform.ownerUserId)
        throw new BadRequestException('Proprietário não pode ser afiliado');
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`affiliate:${platform.id}`}, 0))::text`;
      const previous =
        (await readAffiliateConfig(tx, 'plataformas', platform.id)) ??
        emptyConfig('plataformas');
      const current = previous.affiliates.find((a) => a.userId === userId);
      if (current?.percentageBps === percentageBps)
        return {
          code: await ensureAffiliateCode(tx, platform.id, userId),
          platformId: platform.id,
        };
      const next: AffiliateConfig = {
        ...previous,
        version: previous.version + 1,
        affiliates: current
          ? previous.affiliates.map((a) =>
              a.userId === userId ? { ...a, percentageBps } : a,
            )
          : [...previous.affiliates, { userId, percentageBps }],
      };
      await this.commit(
        tx,
        'plataformas',
        platform.id,
        platform.ownerUserId,
        {
          ownerId: platform.ownerUserId,
          platformId: platform.id,
          platformTag: platform.tag,
        },
        next,
      );
      return {
        code: await ensureAffiliateCode(tx, platform.id, userId),
        platformId: platform.id,
      };
    });
  }

  /**
   * Self-enrolment of an approved account as affiliate of one offer, for trusted server-side
   * callers. The person is listed without an own percentage, so the offer default applies and
   * changes for everybody at once. Idempotent; an offer without a default is closed.
   */
  async joinOffer(ownerId: string, offerId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.authorize(tx, ownerId, 'ofertas', offerId);
      const { platformId } = scope;
      if (!platformId)
        throw new BadRequestException(
          'Afiliados exigem uma oferta vinculada a uma plataforma ativa',
        );
      if (userId === scope.ownerId)
        throw new BadRequestException('Proprietário não pode ser afiliado');
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (
        !user?.isActive ||
        user.isPurged ||
        user.clientStatus !== 'APPROVED' ||
        user.role !== 'USER'
      )
        throw new UnprocessableEntityException({
          code: 'AFFILIATE_ACCOUNT_NOT_ELIGIBLE',
          message: 'Afiliado deve ter uma conta cliente ativa e aprovada',
        });
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`affiliate:${platformId}`}, 0))::text`;
      const previous = await readAffiliateConfig(tx, 'ofertas', offerId);
      if (previous?.defaultPercentageBps == null)
        throw new ConflictException('Oferta fechada para afiliados');
      if (!previous.affiliates.some((a) => a.userId === userId)) {
        if (previous.affiliates.length >= MAX_OFFER_AFFILIATES)
          throw new ConflictException('Limite de afiliados da oferta atingido');
        await this.commit(
          tx,
          'ofertas',
          offerId,
          ownerId,
          { ...scope, platformId },
          {
            ...previous,
            version: previous.version + 1,
            affiliates: [
              ...previous.affiliates,
              { userId, percentageBps: null },
            ],
          },
        );
      }
      return {
        code: await ensureAffiliateCode(tx, platformId, userId, offerId),
        percentageBps: previous.defaultPercentageBps,
      };
    });
  }

  /** Offers of the platform this person may promote now, with the code of each one. */
  joinedOffers(platformId: string, userId: string) {
    return this.prisma.$queryRaw<
      { offerId: string; code: string; percentageBps: number }[]
    >`SELECT c."offerId", c.code, coalesce((member->>'percentageBps')::int, a."defaultPercentageBps") AS "percentageBps"
      FROM "AffiliateCode" c
      JOIN "AffiliateAgreement" a ON a.product = 'ofertas' AND a."productId" = c."offerId"
      CROSS JOIN LATERAL jsonb_array_elements(a.affiliates) member
      WHERE c."platformId" = ${platformId} AND c."userId" = ${userId} AND member->>'userId' = c."userId"
        AND coalesce((member->>'percentageBps')::int, a."defaultPercentageBps") IS NOT NULL
      ORDER BY c."offerId"`;
  }

  /**
   * Sets only the default percentage of an offer, keeping its list and options. Same lock,
   * revision and joint limit as the owner's PUT; repeating the value writes nothing.
   */
  async setOfferDefault(
    actorId: string,
    offerId: string,
    percentageBps: number | null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.authorize(tx, actorId, 'ofertas', offerId);
      const { platformId } = scope;
      if (!platformId)
        throw new BadRequestException(
          'Afiliados exigem uma oferta vinculada a uma plataforma ativa',
        );
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`affiliate:${platformId}`}, 0))::text`;
      const previous =
        (await readAffiliateConfig(tx, 'ofertas', offerId)) ??
        emptyConfig('ofertas');
      if (previous.defaultPercentageBps !== percentageBps)
        await this.commit(
          tx,
          'ofertas',
          offerId,
          actorId,
          { ...scope, platformId },
          {
            ...previous,
            version: previous.version + 1,
            defaultPercentageBps: percentageBps,
          },
        );
      return { percentageBps };
    });
  }

  /**
   * Commissions of one affiliate on one platform, for trusted server-side callers. Same source and
   * states as `receipts`; nothing about the buyer is read.
   */
  async receiptsOnPlatform(
    userId: string,
    platformTag: string,
    options: {
      page: number;
      limit: number;
      startDate?: string;
      endDate?: string;
    },
  ) {
    const { start, end } = parseReceiptFilters({
      startDate: options.startDate,
      endDate: options.endDate,
    });
    const offset = (options.page - 1) * options.limit;
    return this.prisma.$transaction(
      async (tx) => {
        const predicate = Prisma.sql`a."userId" = ${userId} AND t."platformTag" = ${platformTag}
        ${start ? Prisma.sql`AND t."createdAt" >= ${start}` : Prisma.empty}
        ${end ? Prisma.sql`AND t."createdAt" < ${end}` : Prisma.empty}`;
        const [totals, rows] = await Promise.all([
          tx.$queryRaw<
            {
              count: bigint;
              available: Prisma.Decimal;
              locked: Prisma.Decimal;
              reversed: Prisma.Decimal;
            }[]
          >(Prisma.sql`SELECT count(*) AS count,
            coalesce(sum(a.amount) FILTER (WHERE a.state = 'AVAILABLE'), 0) AS available,
            coalesce(sum(a.amount) FILTER (WHERE a.state = 'LOCKED'), 0) AS locked,
            coalesce(sum(a.amount) FILTER (WHERE a.state = 'REVERSED'), 0) AS reversed
            FROM "AffiliateAllocation" a JOIN "Transaction" t ON t.id = a."transactionId" WHERE ${predicate}`),
          tx.$queryRaw<
            {
              transactionId: string;
              paymentRef: string | null;
              amount: Prisma.Decimal;
              state: string;
              isRenewal: boolean;
              createdAt: Date;
              description: string | null;
            }[]
          >(Prisma.sql`SELECT a."transactionId", coalesce(t."domPaymentId", t."externalPaymentId") AS "paymentRef", a.amount, a.state, a."isRenewal", a."createdAt", t.description
            FROM "AffiliateAllocation" a JOIN "Transaction" t ON t.id = a."transactionId"
            WHERE ${predicate}
            ORDER BY a."createdAt" DESC, a."transactionId" ASC LIMIT ${options.limit} OFFSET ${offset}`),
        ]);
        const reais = (value: Prisma.Decimal) =>
          new Prisma.Decimal(value).toNumber();
        return {
          items: rows.map((row) => ({
            transactionId: row.transactionId,
            paymentRef: row.paymentRef,
            amount: reais(row.amount),
            state: row.state,
            isRenewal: row.isRenewal,
            createdAt: row.createdAt,
            // Internal marker of the tenant is not part of the product description.
            description:
              row.description?.replace(/\[TENANT:[^\]]*\]/gi, '').trim() ||
              undefined,
          })),
          total: Number(totals[0].count),
          summary: {
            credited: reais(totals[0].available),
            locked: reais(totals[0].locked),
            reversed: reais(totals[0].reversed),
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async receipts(
    actorId: string,
    pageValue = '1',
    filters: ReceiptFilters = {},
  ) {
    const { start, end, tag, paymentMethod } = parseReceiptFilters(filters);
    if (
      typeof pageValue !== 'string' ||
      !/^[1-9]\d*$/.test(pageValue) ||
      !Number.isSafeInteger(Number(pageValue)) ||
      Number(pageValue) > 1000000
    )
      throw new BadRequestException('Página inválida');
    const page = Number(pageValue),
      offset = (page - 1) * 10;
    return this.prisma.$transaction(
      async (tx) => {
        const actor = await tx.user.findUnique({ where: { id: actorId } });
        if (
          !actor?.isActive ||
          actor.isPurged ||
          actor.role !== 'USER' ||
          actor.clientStatus !== 'APPROVED'
        )
          throw new ForbiddenException(
            'Recebimentos exclusivos de clientes aprovados',
          );
        const predicate = Prisma.sql`a."userId" = ${actorId}
        ${start ? Prisma.sql`AND t."createdAt" >= ${start}` : Prisma.empty}
        ${end ? Prisma.sql`AND t."createdAt" < ${end}` : Prisma.empty}
        ${tag ? Prisma.sql`AND t."platformTag" = ${tag}` : Prisma.empty}
        ${paymentMethod ? Prisma.sql`AND t."paymentMethod"::text = ${paymentMethod}` : Prisma.empty}`;
        const [totals, rows, any] = await Promise.all([
          tx.$queryRaw<
            {
              count: bigint;
              available: Prisma.Decimal;
              locked: Prisma.Decimal;
              reversed: Prisma.Decimal;
            }[]
          >(Prisma.sql`SELECT count(*) AS count,
            coalesce(sum(a.amount) FILTER (WHERE a.state = 'AVAILABLE'), 0) AS available,
            coalesce(sum(a.amount) FILTER (WHERE a.state = 'LOCKED'), 0) AS locked,
            coalesce(sum(a.amount) FILTER (WHERE a.state = 'REVERSED'), 0) AS reversed
            FROM "AffiliateAllocation" a JOIN "Transaction" t ON t.id = a."transactionId" WHERE ${predicate}`),
          tx.$queryRaw<
            {
              transactionId: string;
              amount: Prisma.Decimal;
              state: string;
              isRenewal: boolean;
              createdAt: Date;
              originName: string | null;
            }[]
          >(Prisma.sql`SELECT a."transactionId", a.amount, a.state, a."isRenewal", a."createdAt", coalesce(o.name, pl.name) AS "originName"
            FROM "AffiliateAllocation" a JOIN "Transaction" t ON t.id = a."transactionId"
            LEFT JOIN "Offer" o ON o.id = t."offerId"
            LEFT JOIN "Platform" pl ON pl.tag = t."platformTag"
            WHERE ${predicate}
            ORDER BY a."createdAt" DESC, a."transactionId" ASC LIMIT 10 OFFSET ${offset}`),
          // Unfiltered: the report keeps the affiliate section when the filters match nothing.
          tx.$queryRaw<
            { found: boolean }[]
          >`SELECT EXISTS (SELECT 1 FROM "AffiliateAllocation" WHERE "userId" = ${actorId}) AS found`,
        ]);
        const cents = (amount: Prisma.Decimal) =>
          new Prisma.Decimal(amount).mul(100).toNumber();
        return {
          data: rows.map(({ amount, ...row }) => ({
            ...row,
            amountCents: cents(amount),
          })),
          summary: {
            creditedCents: cents(totals[0].available),
            lockedCents: cents(totals[0].locked),
            reversedCents: cents(totals[0].reversed),
          },
          total: Number(totals[0].count),
          hasAffiliation: Boolean(any[0]?.found),
          page,
          pageSize: 10,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
