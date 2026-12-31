import { findOfferByCodeOrId } from './find-offer-by-code-or-id';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Offer, PaymentMethod } from '@prisma/client';
import { assertClientCanCreate } from '../../application/helpers/client-rules.helper';
import {
  assertOwnershipPreserved,
  resolveFinancialOwner,
} from '../../application/helpers/financial-owner.helper';
import { USER_REPOSITORY } from '../../core/repositories/user.repository.interface';
import type { IUserRepository } from '../../core/repositories/user.repository.interface';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { createWithCoproduction } from '../coproduction/coproduction.service';
import { getModuleAcquirer } from '../module.registry';
import { generateOfferCode } from './offer-code';
import {
  assertOfferItems,
  withDefaultPrices,
  writeOfferItems,
  type OfferItemsDraft,
  type OfferItems,
  type ProductSeed,
} from './offer-product-writer';
import {
  loadFunnelSales,
  loadSaleItems,
  type FunnelSale,
} from './offer-sale-items';
import {
  mirrorOfferFulfillment,
  offerOriginalAmountCents,
  readProductFiles,
  sumAmountCents,
  type FunnelItemInput,
  type OfferProductInput,
} from './offer-products';
import { offerMinimumCents } from './offer-minimum';
import {
  buildOfferListOrder,
  buildOfferListWhere,
  offerListPaging,
} from './offer-list';
import {
  fulfillmentFunnelIssues,
  OfferFulfillmentError,
  parseOfferFulfillment,
  readOfferFulfillment,
  type OfferFulfillment,
} from './offer-fulfillment';
import type {
  CreateOfferDto,
  OfferPreviewPricingDto,
  ListOffersQueryDto,
  UpdateOfferDto,
} from './offer.dto';
import {
  loadCyclePolicyContext,
  quoteOfferCycle,
} from '../billing-core/cycle-pricing';
import {
  pickLegacyOrigin,
  pickWebhookUrl,
  withoutLegacyOrigin,
} from './offer-legacy-origin';
import { isCartCode, loadCart } from './cart';
import {
  OfferValidationError,
  validateOfferInput,
  type NormalizedOffer,
  type OfferInput,
} from './offer.validator';

export type OfferActor = { id: string; role: string };

const CODE_ATTEMPTS = 5;

/** Campos seguros para o checkout público; nunca expõe titular, uso interno ou metadados administrativos. */
export type PublicBump = {
  /** Identificador do item do funil: o id do produto (vai em `bumpCodes` / `funnelProductId`). */
  code: string;
  role: 'BUMP' | 'UPSELL' | 'DOWNSELL';
  name: string;
  description: string | null;
  amountCents: number;
  currency: string;
  /** Rota pública da imagem; null quando o produto não tem imagem. */
  imageUrl: string | null;
  headline: string | null;
  /** Preço "de" riscado; null a menos que seja maior que `amountCents`. */
  originalAmountCents: number | null;
  /** Segundos do cronômetro (só UPSELL/DOWNSELL); null sem cronômetro. */
  countdownSeconds: number | null;
  /** Só no carrinho: a oferta dona do item, que cobra o upsell/downsell. */
  offerCode?: string;
};

/** Produto principal exibido no checkout, com o preço do item. */
export type PublicProduct = {
  code: string | null;
  name: string;
  description: string | null;
  amountCents: number;
  originalAmountCents: number | null;
};

function publicBase() {
  return (
    process.env.PUBLIC_API_URL || 'https://simpay-back.simintermediacoes.com'
  )
    .trim()
    .replace(/\/+$/, '');
}

function publicImageUrl(o: Offer): string | null {
  if (!readOfferFulfillment(o.fulfillment).imageUrl) return null;
  return `${publicBase()}/ofertas/public/${encodeURIComponent(o.code)}/imagem?v=${o.updatedAt.getTime()}`;
}

function productImageUrl(offerCode: string, productId: string): string {
  return `${publicBase()}/ofertas/public/${encodeURIComponent(offerCode)}/produtos/${encodeURIComponent(productId)}/imagem`;
}

function toPublicBump(offer: Offer, f: FunnelSale): PublicBump {
  return {
    code: f.productId,
    role: f.role,
    name: f.name,
    description: f.description,
    amountCents: f.amountCents,
    currency: offer.currency,
    imageUrl: f.hasImage ? productImageUrl(offer.code, f.productId) : null,
    headline: f.headline || null,
    originalAmountCents: f.originalAmountCents,
    countdownSeconds: f.countdownSeconds,
  };
}

export function toPublicOffer(
  offer: Offer,
  bumps: PublicBump[] = [],
  pixPlanCode: string | null = null,
  products: PublicProduct[] = [],
) {
  const metadata = (offer.metadata ?? {}) as Record<string, unknown>;
  return {
    code: offer.code,
    name: offer.name,
    description: offer.description,
    amountCents: offer.amountCents,
    currency: offer.currency,
    acceptedMethods: offer.acceptedMethods,
    maxInstallments: offer.maxInstallments,
    renewalMode: offer.renewalMode,
    intervalType: offer.intervalType,
    intervalCount: offer.intervalCount,
    repetitions: offer.repetitions,
    trialDays: offer.trialDays,
    expiresAt: offer.expiresAt,
    requiresBuyerAddress: metadata.requiresBuyerAddress === true,
    imageUrl: publicImageUrl(offer),
    /** Código `PX-` do plano PIX de origem: a chave do convite do Telegram no api-pagatg. */
    pixPlanCode,
    /** Produtos da oferta, cada um com o preço do item; o total é `amountCents`. */
    products,
    /** Soma dos valores "de" dos itens (só quando supera `amountCents`). */
    originalAmountCents: offerOriginalAmountCents(products),
    bumps,
  };
}

type PricedOffer = Pick<
  Offer,
  | 'amountCents'
  | 'platformTag'
  | 'ownerUserId'
  | 'maxInstallments'
  | 'acceptedMethods'
>;

/** Preços do checkout (PIX, débito, boleto e parcelas) pela política financeira atual. */
function pricingFor(
  context: Awaited<ReturnType<typeof loadCyclePolicyContext>>,
  offer: PricedOffer,
) {
  const quote = (
    method: 'PIX' | 'DEBIT_CARD' | 'CREDIT_CARD' | 'BOLETO',
    n = 1,
  ) => quoteOfferCycle(context, offer, method, n);
  return {
    options: offer.acceptedMethods.includes('CREDIT_CARD')
      ? Array.from({ length: offer.maxInstallments }, (_, i) => {
          const price = quote('CREDIT_CARD', i + 1);
          return {
            installments: i + 1,
            totalAmount: price.totalAmount,
            installmentAmount:
              Math.round((price.totalAmount / (i + 1)) * 100) / 100,
            interestAmount: price.interestAmount ?? 0,
          };
        })
      : [],
    pixAmount: offer.acceptedMethods.includes('PIX')
      ? quote('PIX').totalAmount
      : offer.amountCents / 100,
    debitAmount: offer.acceptedMethods.includes('DEBIT_CARD')
      ? quote('DEBIT_CARD').totalAmount
      : offer.amountCents / 100,
    boletoAmount: offer.acceptedMethods.includes('BOLETO')
      ? quote('BOLETO').totalAmount
      : offer.amountCents / 100,
  };
}

const DEFAULT_METHODS: PaymentMethod[] = ['CREDIT_CARD', 'DEBIT_CARD', 'PIX'];

@Injectable()
export class OfferService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(USER_REPOSITORY) private readonly users: IUserRepository,
  ) {}

  /**
   * `options.coproduction` is the initial agreement (version 0). It is persisted in the same
   * transaction as the offer, under `ofertas`; the legacy REST adapters use it so an agreement sent
   * at creation is never silently dropped.
   */
  async create(
    actor: OfferActor,
    dto: CreateOfferDto,
    options: {
      coproduction?: unknown;
      id?: string;
      /**
       * Oferta de um comerciante da plataforma: o titular é o próprio ator, não o dono dela. Só
       * para chamadores que já validaram o vínculo do comerciante; nunca vem do corpo da API.
       */
      merchantPlatformTag?: string;
    } = {},
  ): Promise<Offer> {
    const { owner, platformTag, createdByUserId } = options.merchantPlatformTag
      ? await this.merchantOwner(actor, options.merchantPlatformTag)
      : await resolveFinancialOwner(this.users, actor.id, {
          ownerUserId: dto.ownerUserId,
          platforms: dto.platformTag ? [dto.platformTag] : undefined,
        });
    assertClientCanCreate(owner);

    // Itens da oferta: o preço é a soma dos produtos. Sem `products`, o `amountCents` + `name`
    // viram um único produto, criado automaticamente com a entrega informada em `fulfillment`.
    const items = await withDefaultPrices(
      this.prisma,
      owner.id,
      this.itemsFor(dto),
    );
    // Preço próprio da oferta (combo) vence a soma dos itens.
    const priceOverrideCents =
      items.products.length && dto.priceCents != null ? dto.priceCents : null;
    const amountCents =
      priceOverrideCents ??
      (items.products.length
        ? sumAmountCents(items.products)
        : (items.standaloneAmountCents ?? 0));

    // Sem campos de recorrência a oferta é uma compra única.
    const renewalMode = dto.renewalMode ?? 'NONE';
    const recurring = renewalMode !== 'NONE';
    const normalized = await this.normalize(
      {
        amountCents,
        acceptedMethods: dto.acceptedMethods ?? DEFAULT_METHODS,
        maxInstallments: dto.maxInstallments ?? 12,
        renewalMode,
        // O intervalo padrão (mensal) só vale quando o modo é recorrente.
        intervalType: dto.intervalType ?? (recurring ? 'MONTH' : null),
        intervalCount: dto.intervalCount ?? (recurring ? 1 : null),
        repetitions: dto.repetitions,
        trialDays: dto.trialDays,
        retryDays: dto.retryDays,
        graceDays: dto.graceDays,
        metadata: withoutLegacyOrigin(dto.metadata),
        acquirer: getModuleAcquirer(platformTag),
      },
      platformTag,
    );

    const fulfillment = await this.checkFulfillment(dto.fulfillment, owner.id);
    assertOfferItems(items);
    const funnel = items.funnel ?? (await this.legacyFunnel(dto, owner.id));
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      try {
        const build = async (db: Prisma.TransactionClient) => {
          const created = await db.offer.create({
            data: {
              ...this.persistable(normalized),
              priceOverrideCents,
              ...(options.id ? { id: options.id } : {}),
              ownerUserId: owner.id,
              createdByUserId,
              platformTag,
              code: generateOfferCode(),
              name: dto.name,
              description: dto.description ?? null,
              expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
              maxUses: dto.maxUses ?? null,
              fulfillment,
            },
          });
          await writeOfferItems(db, created, { ...items, funnel });
          return db.offer.findUniqueOrThrow({ where: { id: created.id } });
        };
        // Oferta, produtos e funil entram juntos: sem acordo inicial, numa transação própria.
        return await (options.coproduction === undefined
          ? this.prisma.$transaction(build)
          : createWithCoproduction(
              this.prisma,
              'ofertas',
              owner.id,
              options.coproduction,
              build,
            ));
      } catch (error) {
        const collision =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002';
        if (!collision || attempt === CODE_ATTEMPTS - 1) throw error;
      }
    }
    throw new Error('unreachable');
  }

  private async merchantOwner(actor: OfferActor, platformTag: string) {
    const owner = await this.users.findById(actor.id);
    if (!owner || owner.isActive === false || owner.role === 'ADMIN')
      throw new BadRequestException(
        'Titular deve ser uma conta não administrativa ativa',
      );
    return { owner, platformTag, createdByUserId: actor.id };
  }

  async update(
    actor: OfferActor,
    id: string,
    dto: UpdateOfferDto,
  ): Promise<Offer> {
    const existing = await this.owned(actor, id);
    // Só o admin reatribui titular/plataforma (o código nunca muda); os demais não podem.
    const destination = await this.resolveReassignment(actor, existing, dto);
    const ownerUserId = destination?.ownerUserId ?? existing.ownerUserId;
    const platformTag = destination
      ? destination.platformTag
      : existing.platformTag;
    const renewalMode = dto.renewalMode ?? existing.renewalMode;
    let items = await this.updatedItems(existing, dto, ownerUserId);
    // Texto/redirect da entrega moram no produto principal; oferta legada sem produto ganha um aqui.
    if (!items && dto.fulfillment !== undefined)
      items = {
        total: existing.amountCents,
        write: {
          products: await this.currentProducts(existing),
          standaloneAmountCents: existing.amountCents,
        },
      };
    // Preço próprio: explícito nesta edição, senão o que já valia.
    const priceOverride =
      dto.priceCents !== undefined
        ? dto.priceCents
        : existing.priceOverrideCents;
    const input: OfferInput = {
      amountCents: priceOverride ?? items?.total ?? existing.amountCents,
      acceptedMethods: dto.acceptedMethods ?? existing.acceptedMethods,
      maxInstallments: dto.maxInstallments ?? existing.maxInstallments,
      renewalMode,
      // Voltar para NONE limpa a recorrência herdada em vez de rejeitá-la.
      intervalType:
        renewalMode === 'NONE'
          ? (dto.intervalType ?? null)
          : (dto.intervalType ?? existing.intervalType),
      intervalCount:
        renewalMode === 'NONE'
          ? (dto.intervalCount ?? null)
          : (dto.intervalCount ?? existing.intervalCount),
      repetitions:
        renewalMode === 'NONE'
          ? (dto.repetitions ?? null)
          : (dto.repetitions ?? existing.repetitions),
      // null limpa o campo; omitido mantém o valor atual.
      trialDays:
        dto.trialDays === undefined ? existing.trialDays : dto.trialDays,
      retryDays:
        dto.retryDays === undefined ? existing.retryDays : dto.retryDays,
      graceDays:
        dto.graceDays === undefined ? existing.graceDays : dto.graceDays,
      metadata: dto.metadata
        ? {
            // O webhook do link só muda quando o corpo traz a chave (null limpa).
            ...pickWebhookUrl(
              existing.metadata as Record<string, unknown> | null,
            ),
            ...withoutLegacyOrigin(dto.metadata),
            ...pickLegacyOrigin(
              existing.metadata as Record<string, unknown> | null,
            ),
          }
        : (existing.metadata as Record<string, unknown> | null),
      acquirer: getModuleAcquirer(platformTag),
    };
    if (items && !destination) {
      const owner = await this.users.findById(existing.ownerUserId);
      assertClientCanCreate(owner);
    }
    const normalized = await this.normalize(input, platformTag);
    const fulfillment = await this.checkFulfillment(
      // Arquivos e imagem são geridos pelas rotas de upload: omitidos na edição, são mantidos.
      dto.fulfillment && {
        ...(readOfferFulfillment(existing.fulfillment).files.length
          ? { files: readOfferFulfillment(existing.fulfillment).files }
          : {}),
        ...(readOfferFulfillment(existing.fulfillment).imageUrl
          ? {
              imageUrl: readOfferFulfillment(existing.fulfillment).imageUrl,
            }
          : {}),
        ...dto.fulfillment,
      },
      ownerUserId,
      existing.id,
    );
    if (items) assertOfferItems(items.write);
    const data: Prisma.OfferUpdateInput = {
      ...this.persistable(normalized),
      ...(destination
        ? {
            owner: { connect: { id: ownerUserId } },
            platformTag,
          }
        : {}),
      ...(dto.priceCents !== undefined
        ? { priceOverrideCents: dto.priceCents }
        : {}),
      name: dto.name,
      description: dto.description,
      isActive: dto.isActive,
      expiresAt:
        dto.expiresAt === null
          ? null
          : dto.expiresAt
            ? new Date(dto.expiresAt)
            : undefined,
      maxUses: dto.maxUses,
      fulfillment,
    };
    // Edição sem produtos, funil nem entrega: um único UPDATE, sem transação.
    if (!items) return this.prisma.offer.update({ where: { id }, data });
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.offer.update({ where: { id }, data });
      await writeOfferItems(tx, saved, items.write);
      if (dto.fulfillment !== undefined) await this.applyDelivery(tx, id, dto);
      return tx.offer.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Itens da criação: `products` explícito, ou um único produto novo a partir de `name` + `amountCents`. */
  private itemsFor(dto: CreateOfferDto): OfferItemsDraft {
    // `products: []` com `amountCents`: oferta sem produtos (cobrança avulsa), sem entrega.
    if (dto.products && dto.products.length === 0)
      return {
        products: [],
        standaloneAmountCents: dto.amountCents,
        funnel: dto.funnel,
      };
    if (dto.products?.length)
      return {
        products: dto.products,
        funnel: dto.funnel,
      };
    if (dto.amountCents === undefined)
      throw new BadRequestException(
        'Informe `products` ou `amountCents` para definir o preço da oferta',
      );
    const f = dto.fulfillment ?? {};
    const text = (v: unknown) =>
      typeof v === 'string' && v.trim() ? v.trim() : null;
    const seed: ProductSeed = {
      description: dto.description ?? null,
      emailBody: text(f.emailBody),
      redirectUrl: text(f.redirectUrl),
      imageUrl: text(f.imageUrl),
      files: Array.isArray(f.files) ? f.files : [],
    };
    return {
      products: [{ name: dto.name, amountCents: dto.amountCents }],
      funnel: dto.funnel,
      seeds: new Map([[0, seed]]),
    };
  }

  /**
   * Compatibilidade: `fulfillment.bumps` (lista de ofertas) vira funil de produtos. Cada bump usa
   * o produto principal da oferta referenciada, ao preço atual dela.
   */
  private async legacyFunnel(
    dto: Pick<UpdateOfferDto, 'fulfillment'>,
    ownerUserId: string,
  ): Promise<FunnelItemInput[] | undefined> {
    if (!dto.fulfillment || !('bumps' in dto.fulfillment)) return undefined;
    const bumps = parseOfferFulfillment(dto.fulfillment).bumps;
    if (!bumps.length) return [];
    const refs = await this.prisma.offerProduct.findMany({
      where: {
        offerId: { in: bumps.map((b) => b.offerId) },
        offer: { ownerUserId, renewalMode: 'NONE' },
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    return bumps.map((b) => {
      const ref = refs.filter((r) => r.offerId === b.offerId);
      if (ref.length === 0)
        throw new BadRequestException(
          'Bump deve referenciar ofertas avulsas existentes do mesmo titular',
        );
      return {
        productId: ref[0].productId,
        role: b.role,
        amountCents: sumAmountCents(ref),
        originalAmountCents: b.originalAmountCents ?? null,
        headline: b.headline ?? null,
        countdownSeconds: b.countdownSeconds ?? null,
        isActive: b.isActive !== false,
      };
    });
  }

  /**
   * Itens a gravar numa edição, ou null quando ela não toca preço, produtos nem funil. `amountCents`
   * sozinho só vale para oferta de um produto (reprecifica o item); com vários, use `products`.
   */
  private async updatedItems(
    existing: Offer,
    dto: UpdateOfferDto,
    ownerUserId: string,
  ): Promise<{ total: number; write: OfferItems } | null> {
    const funnel = dto.funnel ?? (await this.legacyFunnel(dto, ownerUserId));
    const standalone =
      dto.products?.length === 0 ||
      (!dto.products && (await this.isStandalone(existing)));
    if (standalone && (dto.products || dto.amountCents !== undefined)) {
      const price = dto.amountCents ?? existing.amountCents;
      return {
        total: price,
        write: await withDefaultPrices(this.prisma, ownerUserId, {
          products: [],
          standaloneAmountCents: price,
          funnel,
        }),
      };
    }
    const edited = dto.products?.length
      ? dto.products
      : dto.amountCents !== undefined
        ? await this.repriced(existing, dto.amountCents)
        : null;
    if (!edited && funnel === undefined) return null;
    const products = edited ?? (await this.currentProducts(existing));
    const write = await withDefaultPrices(this.prisma, ownerUserId, {
      products,
      funnel,
      standaloneAmountCents: existing.amountCents,
    });
    return {
      total: write.products.length
        ? sumAmountCents(write.products)
        : existing.amountCents,
      write,
    };
  }

  /** `fulfillment.emailBody`/`redirectUrl` da edição vão para o produto principal da oferta. */
  private async applyDelivery(
    tx: Prisma.TransactionClient,
    offerId: string,
    dto: Pick<UpdateOfferDto, 'fulfillment'>,
  ) {
    const f = dto.fulfillment ?? {};
    const data: Prisma.ProductUpdateInput = {};
    const text = (v: unknown) =>
      typeof v === 'string' && v.trim() ? v.trim() : null;
    if ('emailBody' in f) data.emailBody = text(f.emailBody);
    if ('redirectUrl' in f) data.redirectUrl = text(f.redirectUrl);
    if (Object.keys(data).length === 0) return;
    const primary = await tx.offerProduct.findFirst({
      where: { offerId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!primary) return;
    await tx.product.update({ where: { id: primary.productId }, data });
    await mirrorOfferFulfillment(tx, offerId);
  }

  private async currentProducts(existing: Offer): Promise<OfferProductInput[]> {
    const rows = await this.prisma.offerProduct.findMany({
      where: { offerId: existing.id },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    if (rows.length)
      return rows.map((r) => ({
        productId: r.productId,
        amountCents: r.amountCents,
        originalAmountCents: r.originalAmountCents,
      }));
    // Sem itens: oferta sem produtos (cobrança avulsa), que vale pelo próprio preço.
    return [];
  }

  private async isStandalone(existing: Offer): Promise<boolean> {
    return (
      (await this.prisma.offerProduct.count({
        where: { offerId: existing.id },
      })) === 0
    );
  }

  private async repriced(
    existing: Offer,
    amountCents: number,
  ): Promise<OfferProductInput[]> {
    const current = await this.currentProducts(existing);
    if (current.length > 1)
      throw new BadRequestException(
        'Oferta com vários produtos: envie `products` com o preço de cada item',
      );
    const [only] = current;
    return [
      {
        ...only,
        amountCents,
        originalAmountCents:
          only.originalAmountCents != null &&
          only.originalAmountCents > amountCents
            ? only.originalAmountCents
            : null,
      },
    ];
  }

  /**
   * Reassignment of the platform (any account) and of the financial owner (admin only). A non-admin keeps the
   * offer under their own account: they may only move it to a platform they own or back to their personal
   * sales, because `resolveFinancialOwner` requires the platform owner to equal the requested owner.
   * Returns the new destination, or null when nothing changes. Past charges keep the owner they were
   * created with; only future sales and cycles follow the offer.
   */
  private async resolveReassignment(
    actor: OfferActor,
    existing: Offer,
    dto: UpdateOfferDto,
  ): Promise<Pick<Offer, 'ownerUserId' | 'platformTag'> | null> {
    const isAdmin = actor.role === 'ADMIN';
    if (!isAdmin)
      assertOwnershipPreserved(
        { userId: existing.ownerUserId },
        { ownerUserId: dto.ownerUserId },
      );
    if (dto.ownerUserId === undefined && dto.platformTag === undefined)
      return null;
    const target =
      dto.platformTag === undefined ? existing.platformTag : dto.platformTag;
    // Reenviar o destino atual não é reatribuição: vale para a oferta de um comerciante, cujo
    // titular difere do dono da plataforma.
    if (
      (dto.ownerUserId ?? existing.ownerUserId) === existing.ownerUserId &&
      (target || null) === existing.platformTag
    )
      return null;
    const { owner, platformTag } = await resolveFinancialOwner(
      this.users,
      actor.id,
      {
        ownerUserId: isAdmin ? dto.ownerUserId : existing.ownerUserId,
        platforms: target ? [target] : undefined,
      },
    );
    assertClientCanCreate(owner);
    const next = { ownerUserId: String(owner.id), platformTag };
    const unchanged =
      next.ownerUserId === existing.ownerUserId &&
      (next.platformTag ?? null) === (existing.platformTag ?? null);
    return unchanged ? null : next;
  }

  async list(actor: OfferActor, query: ListOffersQueryDto = {}) {
    const isAdmin = actor.role === 'ADMIN';
    if (!isAdmin && query.ownerUserId && query.ownerUserId !== actor.id)
      throw new ForbiddenException('Titular não autorizado');
    const where = buildOfferListWhere(
      { ownerUserId: isAdmin ? query.ownerUserId : actor.id },
      query,
      {
        usedCount: this.prisma.offer.fields.usedCount,
        maxUses: this.prisma.offer.fields.maxUses,
      },
    );
    const ownerSearch = isAdmin ? query.ownerSearch?.trim() : undefined;
    if (ownerSearch)
      where.owner = {
        OR: [
          { name: { contains: ownerSearch, mode: 'insensitive' } },
          { email: { contains: ownerSearch, mode: 'insensitive' } },
        ],
      };
    const include = isAdmin
      ? { owner: { select: { id: true, name: true, email: true } } }
      : undefined;
    const orderBy = buildOfferListOrder(query.sort);
    const paging = offerListPaging(query);
    // Sem page/pageSize a resposta segue sendo a lista completa (compatibilidade).
    if (!paging)
      return this.withDeletable(
        await this.prisma.offer.findMany({ where, orderBy, include }),
      );
    const [data, total] = await Promise.all([
      this.prisma.offer.findMany({
        where,
        include,
        orderBy,
        skip: paging.skip,
        take: paging.pageSize,
      }),
      this.prisma.offer.count({ where }),
    ]);
    return {
      data: await this.withDeletable(data),
      meta: {
        page: paging.page,
        pageSize: paging.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / paging.pageSize)),
      },
    };
  }

  async get(actor: OfferActor, id: string): Promise<Offer> {
    return this.owned(actor, id);
  }

  /** Oferta com os produtos (itens principais) e o funil, para o painel editar. */
  async getDetail(actor: OfferActor, id: string) {
    const offer = await this.owned(actor, id);
    const [products, funnel] = await Promise.all([
      this.prisma.offerProduct.findMany({
        where: { offerId: id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        include: { product: true },
      }),
      this.prisma.offerFunnelItem.findMany({
        where: { offerId: id },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        include: { product: true },
      }),
    ]);
    const view = (p: (typeof products)[number]['product']) => ({
      productId: p.id,
      name: p.name,
      description: p.description,
      isActive: p.isActive,
      hasImage: Boolean(p.imageUrl),
      fileCount: readProductFiles(p.files).length,
    });
    return {
      ...offer,
      products: products.map((r) => ({
        ...view(r.product),
        amountCents: r.amountCents,
        originalAmountCents: r.originalAmountCents,
      })),
      funnel: funnel.map((r) => ({
        ...view(r.product),
        role: r.role,
        amountCents: r.amountCents,
        originalAmountCents: r.originalAmountCents,
        headline: r.headline,
        countdownSeconds: r.countdownSeconds,
        isActive: r.isActive,
        productIsActive: r.product.isActive,
      })),
    };
  }

  async deactivate(actor: OfferActor, id: string): Promise<Offer> {
    await this.owned(actor, id);
    return this.prisma.offer.update({
      where: { id },
      data: { isActive: false },
    });
  }

  /** Ids, entre `ids`, de ofertas com transações, cobranças, assinaturas ou acessos. */
  private async idsWithHistory(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const query = {
      where: { offerId: { in: ids } },
      select: { offerId: true },
      distinct: ['offerId' as const],
    };
    const found = await Promise.all([
      this.prisma.transaction.findMany(query),
      this.prisma.charge.findMany(query),
      this.prisma.billingContract.findMany(query),
      this.prisma.offerAccess.findMany(query),
    ]);
    return new Set(found.flat().map((row) => row.offerId as string));
  }

  /** `deletable`: sem histórico, logo `DELETE` exclui em vez de desativar. */
  private async withDeletable<T extends { id: string }>(offers: T[]) {
    const used = await this.idsWithHistory(offers.map((o) => o.id));
    return offers.map((o) => ({ ...o, deletable: !used.has(o.id) }));
  }

  /**
   * Exclui a oferta quando ela nunca vendeu (sem transações, cobranças,
   * assinaturas ou acessos); com histórico, apenas desativa.
   */
  async remove(
    actor: OfferActor,
    id: string,
  ): Promise<{ deleted: boolean; offer?: Offer }> {
    await this.owned(actor, id);
    const history = { where: { offerId: id } };
    if ((await this.idsWithHistory([id])).size > 0)
      return { deleted: false, offer: await this.deactivate(actor, id) };
    await this.prisma.$transaction([
      this.prisma.pixelConfig.deleteMany(history),
      this.prisma.offerCodeAlias.deleteMany(history),
      this.prisma.offer.delete({ where: { id } }),
    ]);
    return { deleted: true };
  }

  async previewPricing(actor: OfferActor, dto: OfferPreviewPricingDto) {
    const stored = dto.offerId ? await this.owned(actor, dto.offerId) : null;
    const destination: Pick<Offer, 'ownerUserId' | 'platformTag'> =
      stored ??
      (await resolveFinancialOwner(this.users, actor.id, {
        ownerUserId: dto.ownerUserId,
        platforms: dto.platformTag ? [dto.platformTag] : undefined,
      }).then(({ owner, platformTag }) => ({
        ownerUserId: String(owner.id),
        platformTag: platformTag ?? null,
      })));
    const draft = {
      ...destination,
      amountCents: dto.amountCents,
      maxInstallments: dto.maxInstallments,
      acceptedMethods: dto.acceptedMethods,
    };
    const offered = new Set(dto.bumpProductIds ?? []);
    const valid = offered.size
      ? await this.prisma.product.findMany({
          where: {
            id: { in: [...offered] },
            ownerUserId: destination.ownerUserId,
            isActive: true,
          },
          select: { id: true, name: true, description: true, imageUrl: true },
        })
      : [];
    const byId = new Map(valid.map((p) => [p.id, p]));
    const extras = new Map((dto.bumps ?? []).map((b) => [b.productId, b]));
    const bumps = [...offered].flatMap((id) => {
      const product = byId.get(id);
      const extra = extras.get(id);
      return product && extra && extra.isActive !== false
        ? [{ product, extra }]
        : [];
    });
    // Só os bumps marcados entram no preço; a prévia pede de novo a cada marcação.
    const chosen = bumps.filter(({ product }) =>
      dto.selectedBumpProductIds?.includes(product.id),
    );
    return {
      pricing: pricingFor(await loadCyclePolicyContext(this.prisma, draft), {
        ...draft,
        amountCents:
          draft.amountCents +
          chosen.reduce((n, { extra }) => n + extra.amountCents, 0),
      }),
      bumps: bumps.map(({ product, extra }) => ({
        productId: product.id,
        code: product.id,
        role: 'BUMP' as const,
        name: product.name,
        description: product.description,
        amountCents: extra.amountCents,
        currency: 'BRL',
        imageUrl: null,
        headline: extra.headline?.trim() || null,
        originalAmountCents:
          extra.originalAmountCents != null &&
          extra.originalAmountCents > extra.amountCents
            ? extra.originalAmountCents
            : null,
        countdownSeconds: null,
      })),
    };
  }

  async publicPricing(code: string, bumpCodes: string[] = []) {
    const { bumps } = await this.getPublicByCode(code);
    const offer = isCartCode(code)
      ? (await loadCart(this.prisma, code)).sale
      : await this.prisma.offer.findUniqueOrThrow({ where: { code } });
    const available = bumps.filter((b) => b.role === 'BUMP');
    const chosen = [...new Set(bumpCodes)].map((c) => {
      const bump = available.find((b) => b.code === c);
      if (!bump) throw new BadRequestException('Order bump indisponível');
      return bump;
    });
    return this.checkoutPricing({
      ...offer,
      amountCents:
        offer.amountCents + chosen.reduce((n, b) => n + b.amountCents, 0),
    });
  }

  /** Checkout prices of an offer as if it cost `amountCents` (e.g. after a voucher). */
  async pricingAtAmount(offerId: string, amountCents: number) {
    const offer = await this.prisma.offer.findUniqueOrThrow({
      where: { id: offerId },
    });
    return this.checkoutPricing({ ...offer, amountCents });
  }

  private async checkoutPricing(offer: PricedOffer) {
    return pricingFor(await loadCyclePolicyContext(this.prisma, offer), offer);
  }

  async getPublicByCode(code: string, now = new Date()) {
    if (isCartCode(code)) return this.publicCart(code, now);
    const offer = await findOfferByCodeOrId(this.prisma, code);
    const unavailable =
      !offer ||
      !offer.isActive ||
      (offer.expiresAt && offer.expiresAt <= now) ||
      (offer.maxUses !== null && offer.usedCount >= offer.maxUses);
    if (unavailable) throw new NotFoundException('Oferta não encontrada');
    const pixAlias = await this.prisma.offerCodeAlias.findFirst({
      where: { offerId: offer.id, kind: 'PX', isActive: true },
      orderBy: { createdAt: 'desc' },
      select: { code: true },
    });
    const sale = await loadSaleItems(this.prisma, offer);
    return toPublicOffer(
      offer,
      await this.publicBumps(offer),
      pixAlias?.code ?? null,
      sale.map((i) => ({
        code: i.productId,
        name: i.name,
        description: i.description,
        amountCents: i.amountCents,
        originalAmountCents: i.originalAmountCents,
      })),
    );
  }

  /** O carrinho no mesmo formato de uma oferta, para o checkout ser um só. */
  private async publicCart(code: string, now: Date) {
    const cart = await loadCart(this.prisma, code, now);
    return {
      ...toPublicOffer(
        cart.sale,
        cart.funnel.map((f) => ({
          ...toPublicBump(f.offer, f),
          offerCode: f.offer.code,
        })),
        null,
        cart.products.map((p) => ({
          code: p.productId,
          name: p.name,
          description: p.description,
          amountCents: p.amountCents,
          originalAmountCents: p.originalAmountCents,
        })),
      ),
      imageUrl: null,
      cart: true,
    };
  }

  /** Bumps/upsell/downsell vendáveis, só com dados seguros (sem entrega, titular ou id interno). */
  private async publicBumps(offer: Offer): Promise<PublicBump[]> {
    const funnel = await loadFunnelSales(this.prisma, offer);
    return funnel.map((f) => toPublicBump(offer, f));
  }

  /**
   * Valida o JSON de entrega e as ofertas referenciadas (mesmo titular, avulsas, existentes,
   * diferentes da própria). Devolve o JSON normalizado para persistir.
   */
  private async checkFulfillment(
    raw: Record<string, unknown> | undefined,
    ownerUserId: string,
    selfId?: string,
  ): Promise<Prisma.InputJsonValue | undefined> {
    if (raw === undefined) return undefined;
    let parsed: OfferFulfillment;
    try {
      parsed = parseOfferFulfillment(raw);
    } catch (error) {
      if (error instanceof OfferFulfillmentError)
        throw new BadRequestException(error.issues.join('. '));
      throw error;
    }
    if (parsed.bumps.length) {
      if (selfId && parsed.bumps.some((b) => b.offerId === selfId))
        throw new BadRequestException(
          'Uma oferta não pode ser bump de si mesma',
        );
      const found = await this.prisma.offer.findMany({
        where: {
          id: { in: parsed.bumps.map((b) => b.offerId) },
          ownerUserId,
          renewalMode: 'NONE',
        },
        select: { id: true, amountCents: true },
      });
      if (found.length !== parsed.bumps.length)
        throw new BadRequestException(
          'Bump deve referenciar ofertas avulsas existentes do mesmo titular',
        );
      const issues = fulfillmentFunnelIssues(parsed.bumps);
      const price = new Map(found.map((o) => [o.id, o.amountCents]));
      for (const b of parsed.bumps)
        if (
          b.originalAmountCents != null &&
          b.originalAmountCents <= (price.get(b.offerId) ?? 0)
        )
          issues.push('O valor "de" deve ser maior que o preço da oferta');
      if (issues.length) throw new BadRequestException(issues.join('. '));
    }
    return parsed as unknown as Prisma.InputJsonValue;
  }

  private async normalize(
    input: OfferInput,
    platformTag?: string | null,
  ): Promise<NormalizedOffer> {
    try {
      return validateOfferInput({
        ...input,
        minAmountCents: await offerMinimumCents(
          this.prisma,
          platformTag ?? null,
          Array.isArray(input.acceptedMethods) ? input.acceptedMethods : [],
        ),
      });
    } catch (error) {
      if (error instanceof OfferValidationError)
        throw new BadRequestException(error.issues.join('. '));
      throw error;
    }
  }

  private persistable(offer: NormalizedOffer) {
    return {
      ...offer,
      metadata: (offer.metadata ?? undefined) as
        Prisma.InputJsonValue | undefined,
    };
  }

  /** Cliente só enxerga e altera ofertas que possui; admin mantém o escopo global. */
  private async owned(actor: OfferActor, id: string): Promise<Offer> {
    const offer = await this.prisma.offer.findUnique({ where: { id } });
    if (!offer || (actor.role !== 'ADMIN' && offer.ownerUserId !== actor.id))
      throw new NotFoundException('Oferta não encontrada');
    return offer;
  }
}
