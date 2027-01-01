import { findOfferByCodeOrId } from './find-offer-by-code-or-id';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  PaymentMethod,
  Prisma,
  TransactionStatus,
  type Offer,
} from '@prisma/client';
import { normalizeBoletoAddress } from './offer-boleto-address';
import { platformGatewayToken } from '../../application/helpers/explicit-platform.helper';
import { PixelService } from '../pixel/pixel.service';
import { selectPixels } from '../pixel/select-pixels';
import { platformIdOfOffer } from '../affiliate/affiliate-platform';
import { paymentTracking } from '../platform-core/payment-tracking';
import { USER_REPOSITORY } from '../../core/repositories/user.repository.interface';
import type { IUserRepository } from '../../core/repositories/user.repository.interface';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { PaymentGatewayResolver } from '../../infrastructure/http/payment-gateway.resolver';
import { ExternalRefService } from '../billing-core/external-ref.service';
import { markChargeSettled } from '../billing-core/charge-settlement';
import { CheckoutCartService } from '../cart-recovery/checkout-cart.service';
import { coproductionKeyFor } from './offer-coproduction';
import { boletoDueDaysOf, offerGatewayLinkInput } from './offer-gateway-link';
import {
  captureCoproduction,
  withCoproduction,
} from '../coproduction/coproduction.service';
import { priceOfferCycle } from '../billing-core/cycle-pricing';
import { isDomCashbackActive } from '../platform-taxas/platform-taxas.store';
import { captureAffiliate } from '../affiliate/affiliate-capture';
import {
  recordCheckoutContext,
  type CheckoutClient,
} from '../pixel/checkout-context';
import { persistLinkCharge } from '../platform-core/link-settlement';
import { transactionPlatformTagData } from '../platform-core/transaction-platform';
import {
  discardDraftOnRejection,
  isDefinitiveDomRejection,
  markPreDispatchNoCharge,
} from '../unified-platform/payments/dom-rejection';
import {
  loadFunnelSales,
  loadSaleItems,
  mainChargeItems,
  type FunnelSale,
} from './offer-sale-items';
import {
  captureCart,
  cartChargeItems,
  isCartCode,
  loadCart,
  withAffiliate,
  type CartSale,
} from './cart';
import {
  readOfferFulfillment,
  type ChargeItem,
  type FulfillmentRole,
} from './offer-fulfillment';
import {
  findOfferVoucherQuote,
  type OfferVoucherQuote,
} from '../../application/use-cases/voucher/voucher-offer';
import type { OfferChargeDto, OfferValidateVoucherDto } from './offer.dto';

const METHODS: Record<OfferChargeDto['paymentMethod'], PaymentMethod> = {
  pix: PaymentMethod.PIX,
  credit_card: PaymentMethod.CREDIT_CARD,
  debit_card: PaymentMethod.DEBIT_CARD,
  boleto: PaymentMethod.BOLETO,
};

const METHOD_LABEL: Record<PaymentMethod, string> = {
  PIX: 'PIX',
  CREDIT_CARD: 'cartão de crédito',
  DEBIT_CARD: 'cartão de débito',
  BOLETO: 'boleto',
};

export type OfferChargeResult = {
  id: string;
  transactionId: string;
  chargeId: string;
  status: string;
  pixContent: string | null;
  qrCode?: string | null;
  pixExpire?: string | null;
  amount: number;
  /** Preço base sem juros (já com cupom), para o pixel do navegador bater com o servidor. */
  baseAmount: number;
  /** Pixels definidos para esta venda (afiliado gravado na venda > oferta > plataforma). */
  pixelIds?: string[];
  redirectUrl?: string | null;
  /** Só boleto: PDF/URL do boleto, linha digitável e vencimento (null = sem vencimento). */
  boletoUrl?: string | null;
  boletoDigitableLine?: string | null;
  boletoExpiresAt?: string | null;
};

function mapGatewayStatus(status: string | null | undefined) {
  const s = (status ?? '').toUpperCase();
  if (s === 'PAID' || s === 'APPROVED' || s === 'COMPLETED')
    return TransactionStatus.COMPLETED;
  if (s === 'FAILED' || s === 'REJECTED' || s === 'EXPIRED')
    return TransactionStatus.FAILED;
  if (s === 'REFUNDED') return TransactionStatus.REFUNDED;
  if (s === 'CHARGEBACK') return TransactionStatus.CHARGEBACK;
  return TransactionStatus.PENDING;
}

function chosenBumps<T extends FunnelSale>(
  input: Pick<OfferChargeDto, 'bumpCodes'>,
  available: readonly T[],
): T[] {
  return [...new Set(input.bumpCodes ?? [])].map((code) => {
    const bump = available.find(
      (f) => f.role === 'BUMP' && f.productId === code,
    );
    if (!bump) throw new BadRequestException('Order bump indisponível');
    return bump;
  });
}

/**
 * Checkout público de uma Offer avulsa (renewalMode NONE): PIX, cartão e boleto. Espelha o fluxo
 * corrigido do link de pagamento (taxas, rascunho FINAL_NET, persistência, coprodução) e
 * grava a Charge canônica. Assinaturas ficam fora de escopo.
 */
@Injectable()
export class OfferCheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(USER_REPOSITORY) private readonly users: IUserRepository,
    private readonly gateways: PaymentGatewayResolver,
    private readonly refs: ExternalRefService,
    @Optional() private readonly pixels?: PixelService,
    @Optional() private readonly recoveryCarts?: CheckoutCartService,
  ) {}

  async charge(
    code: string,
    input: OfferChargeDto & { client?: CheckoutClient },
    now = new Date(),
  ): Promise<OfferChargeResult> {
    const cart = isCartCode(code)
      ? await loadCart(this.prisma, code, now)
      : null;
    if (cart && (input.parentChargeId || input.voucherCode?.trim()))
      throw new BadRequestException(
        'Carrinho não aceita cupom, e o upsell é cobrado na oferta do item',
      );
    const offer = cart?.sale ?? (await this.findCheckoutOffer(code, now));
    const isFunnel = Boolean(input.parentChargeId);
    // Upsell/downsell não consome a cota da oferta (como no link legado).
    if (!isFunnel && offer.maxUses !== null && offer.usedCount >= offer.maxUses)
      throw new BadRequestException('Limite de usos da oferta atingido');
    if (offer.renewalMode !== 'NONE')
      throw new BadRequestException(
        'Ofertas de assinatura ainda não têm checkout público; use uma oferta avulsa',
      );

    const method = METHODS[input.paymentMethod];
    if (!method) throw new BadRequestException('Meio de pagamento inválido');
    if (!offer.acceptedMethods.includes(method))
      throw new BadRequestException(
        `Esta oferta não aceita pagamento via ${METHOD_LABEL[method]}`,
      );
    const isPix = method === PaymentMethod.PIX;
    const isDebit = method === PaymentMethod.DEBIT_CARD;
    const isBoleto = method === PaymentMethod.BOLETO;
    if (isBoleto && (isFunnel || input.bumpCodes?.length))
      throw new BadRequestException(
        'Boleto não aceita order bumps nem upsell/downsell; escolha PIX ou cartão',
      );
    // Endereço é obrigatório para boleto (mesma regra e mensagem do boleto legado).
    const boletoAddress = isBoleto ? normalizeBoletoAddress(input) : null;
    const installments =
      isPix || isDebit || isBoleto ? 1 : (input.installments ?? 1);
    if (
      !Number.isInteger(installments) ||
      installments < 1 ||
      installments > offer.maxInstallments
    )
      throw new BadRequestException(
        `Parcelamento permitido: de 1 a ${offer.maxInstallments}`,
      );
    if (!isPix && !isBoleto && !input.card)
      throw new BadRequestException('Dados do cartão são obrigatórios');

    const platformTag = (offer.platformTag ?? 'GLOBAL').toUpperCase();
    const acquirer = this.gateways.acquirerForSlug(platformTag);
    const capabilities = this.gateways.capabilitiesFor(acquirer);
    if (!capabilities.methods.has(method))
      throw new BadRequestException(
        `O adquirente desta oferta não suporta ${METHOD_LABEL[method]}`,
      );
    if (installments > capabilities.maxInstallments)
      throw new BadRequestException(
        `O adquirente desta oferta permite até ${capabilities.maxInstallments} parcelas`,
      );
    const gateway = this.gateways.byAcquirer(acquirer);

    const domToken = platformGatewayToken(platformTag, process.env.DOM_TOKEN);
    if (!domToken)
      throw new BadRequestException('Token do gateway não configurado');

    // ── Funil: upsell/downsell cobra só a oferta ligada a um pedido pago do mesmo comprador;
    //    senão a oferta principal + order bumps escolhidos. Taxas incidem sobre o cobrado. ──
    const funnel = isFunnel ? await this.resolveFunnel(offer, input) : null;
    if (funnel && input.bumpCodes?.length)
      throw new BadRequestException('Upsell/downsell não aceita order bumps');
    const cartBumps = cart ? chosenBumps(input, cart.funnel) : [];
    const bumps = cart
      ? cartBumps
      : funnel
        ? []
        : await this.resolveBumps(offer, input);
    // Um pedido pode levar vários produtos: um item `MAIN` por produto da oferta, mais os bumps.
    const items: ChargeItem[] = cart
      ? cartChargeItems(cart, cartBumps)
      : funnel
        ? [
            {
              role: funnel.role,
              offerId: offer.id,
              productId: funnel.productId,
              title: funnel.name,
              amountCents: funnel.amountCents,
            },
          ]
        : [
            ...mainChargeItems(
              offer.id,
              await loadSaleItems(this.prisma, offer),
              offer.priceOverrideCents,
            ),
            ...bumps.map((b): ChargeItem => ({
              role: 'BUMP',
              offerId: offer.id,
              productId: b.productId,
              title: b.name,
              amountCents: b.amountCents,
            })),
          ];
    const itemsCents = items.reduce((n, i) => n + i.amountCents, 0);
    // Cupom: o desconto sai do valor da venda, antes das taxas (taxas e coprodução incidem sobre
    // o valor já descontado). O uso só é consumido quando a Charge é paga.
    const voucher = input.voucherCode?.trim()
      ? await this.quoteVoucher(
          offer,
          input.voucherCode,
          itemsCents,
          funnel,
          now,
        )
      : null;
    const chargedBaseCents = voucher ? voucher.finalAmountCents : itemsCents;
    const financialQuote = await priceOfferCycle(
      this.prisma,
      offer,
      method,
      installments,
      undefined,
      chargedBaseCents,
    );
    const { totalAmount, netAmount, domFee, totalFee, platformFee } =
      financialQuote;

    const key = coproductionKeyFor(offer);
    const coproduction = cart
      ? await captureCart(this.prisma, cart, items, {
          tracking: input.tracking,
          email: input.customerEmail,
        })
      : await captureAffiliate(
          this.prisma,
          await captureCoproduction(
            this.prisma,
            key.product,
            key.productId,
            offer.ownerUserId,
            platformTag,
          ),
          {
            product: key.product,
            productId: key.productId,
            ownerUserId: offer.ownerUserId,
            platformTag,
            // Upsell of a cart item: the affiliate that brought the item.
            tracking: withAffiliate(
              input.tracking,
              funnel?.affiliateCode ?? null,
            ),
            buyerEmail: input.customerEmail,
          },
        );

    const document = input.customerDocument.replace(/\D/g, '');
    const phone = (input.customerPhone ?? '').replace(/\D/g, '');
    const mainDescription = offer.description
      ? `${offer.name} | ${offer.description}`
      : offer.name;
    const baseDescription = funnel
      ? `${mainDescription} | ${funnel.name} | ${funnel.role === 'UPSELL' ? 'Upsell' : 'Downsell'}`
      : cart
        ? `Carrinho: ${items.map((i) => i.title).join(' + ')}`.slice(0, 250)
        : `${mainDescription}${bumps.map((b) => ` + ${b.name}`).join('')}`;
    const txId = randomUUID();
    const saleRef = cart ? { cartId: offer.id } : { offerId: offer.id };
    const claimed = cart ? cart.items.map((i) => i.offer) : [offer];
    const snapshot = {
      financialSnapshot: withCoproduction(
        financialQuote.financialSnapshot,
        coproduction,
      ),
      ...saleRef,
      userId: offer.ownerUserId,
      amount: new Prisma.Decimal(totalAmount),
      netAmount: new Prisma.Decimal(netAmount),
      paymentMethod: method,
      totalFee: new Prisma.Decimal(totalFee),
      acquirerFee: new Prisma.Decimal(domFee),
      platformFee: new Prisma.Decimal(platformFee),
      description:
        platformTag !== 'GLOBAL'
          ? `${baseDescription} [TENANT:${platformTag}]`
          : baseDescription,
      ...transactionPlatformTagData(platformTag),
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerDocument: document,
      customerPhone: phone || null,
      tracking: paymentTracking(input.tracking),
      installments,
    };

    // ── Gancho gateway: link de pagamento do adquirente, criado na primeira cobrança ──
    const domLinkId = await this.gatewayLinkId(
      offer,
      acquirer,
      domToken,
      gateway,
      cart,
    );

    // ── Reserva de uso + Charge PENDING + rascunho FINAL_NET (tudo ou nada) ──
    const charge = await this.prisma.$transaction(async (p) => {
      if (!funnel) {
        // Fixed order: two carts sharing offers never wait on each other.
        for (const { id, maxUses } of [...claimed].sort((a, b) =>
          a.id.localeCompare(b.id),
        )) {
          const { count } = await p.offer.updateMany({
            where: {
              id,
              isActive: true,
              ...(maxUses !== null ? { usedCount: { lt: maxUses } } : {}),
            },
            data: { usedCount: { increment: 1 } },
          });
          if (count !== 1)
            throw new BadRequestException('Limite de usos da oferta atingido');
        }
      }
      await p.wallet.upsert({
        where: { userId: offer.ownerUserId },
        update: {},
        create: { userId: offer.ownerUserId, balance: 0 },
      });
      await p.transaction.create({
        data: {
          ...snapshot,
          id: txId,
          status: 'DRAFT',
          settlementBasis: 'FINAL_NET',
        },
      });
      const created = await p.charge.create({
        data: {
          ...saleRef,
          ownerUserId: offer.ownerUserId,
          amountCents: Math.round(totalAmount * 100),
          currency: offer.currency,
          method,
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          customerDocument: document,
          transactionId: txId,
          attempts: 1,
          snapshot: {
            baseAmountCents: chargedBaseCents,
            items: items as unknown as Prisma.InputJsonValue,
            ...(voucher
              ? {
                  voucher: {
                    voucherId: voucher.voucherId,
                    code: voucher.code,
                    originalAmountCents: voucher.originalAmountCents,
                    discountAmountCents: voucher.discountAmountCents,
                    finalAmountCents: voucher.finalAmountCents,
                  },
                }
              : {}),
            ...(funnel
              ? {
                  parentChargeId: funnel.parentChargeId,
                  funnelRole: funnel.role,
                  funnelProductId: funnel.productId,
                }
              : {}),
            installments,
            totalFee,
            acquirerFee: domFee,
            platformFee,
            netAmount,
            acquirer,
            financial: (snapshot.financialSnapshot ??
              null) as Prisma.InputJsonValue,
          },
        },
      });
      if (input.recoveryToken && !funnel)
        await this.recoveryCarts?.linkSale(p, input.recoveryToken, {
          ...saleRef,
          transactionId: txId,
          chargeId: created.id,
          method,
        });
      return created;
    });

    await recordCheckoutContext(this.prisma, {
      transactionId: txId,
      offerId: offer.id,
      tracking: input.tracking,
      client: input.client,
    });

    // Pixels definidos para esta venda: o afiliado gravado na compra (mesma regra da
    // comissão), e não o `src` do link, que pode ser o nome do anúncio.
    let pixelIds: string[] | undefined;
    const affFromSale =
      typeof input.tracking === 'object' && input.tracking !== null
        ? paymentTracking(input.tracking).aff
        : undefined;
    const platformId = offer.platformTag
      ? await platformIdOfOffer(
          this.prisma,
          offer.id,
          offer.platformTag ?? undefined,
        )
      : null;
    if (this.pixels && platformId) {
      const targets = selectPixels(
        await this.pixels.targets(platformId, affFromSale, offer.id),
      ).map((t) => t.pixelId);
      if (targets.length) pixelIds = targets;
    }

    // Rejeição definitiva do adquirente: descarta rascunho, Charge e devolve a reserva de uso.
    const releasing = {
      transaction: {
        deleteMany: (args: Prisma.TransactionDeleteManyArgs) =>
          this.prisma.$transaction(async (p) => {
            await p.charge.deleteMany({ where: { transactionId: txId } });
            if (!funnel)
              await p.offer.updateMany({
                where: {
                  id: { in: claimed.map((o) => o.id) },
                  usedCount: { gt: 0 },
                },
                data: { usedCount: { decrement: 1 } },
              });
            return p.transaction.deleteMany(args);
          }),
      },
    } as never;

    const description = `${snapshot.description} [LINK_CHARGE:${txId}]`;
    if (isBoleto) {
      const result = await discardDraftOnRejection(
        releasing,
        txId,
        async () => {
          const out = await gateway.chargeBoletoForLink(domToken, {
            cashbackDisabled: !isDomCashbackActive(financialQuote.policyTag),
            amount: totalAmount,
            description,
            customerName: input.customerName,
            customerEmail: input.customerEmail,
            customerDocument: document,
            customerPhone: phone,
            documentType:
              input.documentType ?? (document.length === 14 ? 'CNPJ' : 'CPF'),
            codExternal: txId,
            expireDays: boletoDueDaysOf(offer.metadata),
            address: boletoAddress!,
          });
          // O gateway recusou gerar o boleto (failed ou sem link/linha digitável): nada foi
          // emitido, então rascunho, Charge e reserva de uso são descartados.
          if (
            String(out.status ?? '').toLowerCase() === 'failed' ||
            (!out.boletoUrl && !out.digitableLine)
          )
            throw markPreDispatchNoCharge(
              new BadRequestException(
                'Não foi possível gerar o boleto no gateway. Verifique os dados e tente novamente.',
              ),
            );
          return out;
        },
      );
      const saved = await this.persist(
        { ...snapshot, domPaymentId: result.id },
        TransactionStatus.PENDING,
        txId,
        null,
        null,
      );
      await this.recoveryStep(input.recoveryToken, txId, 'BOLETO');
      const metadata = (offer.metadata ?? {}) as Record<string, unknown>;
      return {
        id: result.id,
        transactionId: saved.id,
        chargeId: charge.id,
        status: result.status ?? 'pending',
        pixContent: null,
        amount: chargedBaseCents / 100,
        baseAmount: chargedBaseCents / 100,
        pixelIds,
        redirectUrl:
          readOfferFulfillment(offer.fulfillment).redirectUrl ??
          (typeof metadata.redirectUrl === 'string'
            ? metadata.redirectUrl
            : null),
        boletoUrl: result.boletoUrl ?? null,
        boletoDigitableLine: result.digitableLine ?? null,
        boletoExpiresAt: result.dueDate ?? null,
      };
    }
    if (isPix) {
      const result = await discardDraftOnRejection(releasing, txId, () =>
        gateway.chargePixForLink(domToken, {
          cashbackDisabled: !isDomCashbackActive(financialQuote.policyTag),
          domLinkId,
          amount: totalAmount,
          description,
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          customerDocument: document,
          customerPhone: phone,
          documentType:
            input.documentType ?? (document.length === 14 ? 'CNPJ' : 'CPF'),
          codExternal: txId,
        }),
      );
      const status = TransactionStatus.PENDING;
      const saved = await this.persist(
        { ...snapshot, domPaymentId: result.id },
        status,
        txId,
        result.pixContent ?? null,
        result.pixExpire ? new Date(result.pixExpire) : null,
      );
      await this.recoveryStep(input.recoveryToken, txId, 'PIX');
      return {
        ...result,
        transactionId: saved.id,
        chargeId: charge.id,
        amount: chargedBaseCents / 100,
        baseAmount: chargedBaseCents / 100,
        pixelIds,
      };
    }

    const result = await discardDraftOnRejection(releasing, txId, () =>
      gateway.chargePaymentLink(domToken, {
        cashbackDisabled: !isDomCashbackActive(financialQuote.policyTag),
        domLinkId,
        amount: totalAmount,
        description,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        customerDocument: document,
        customerPhone: phone,
        paymentMethod: input.paymentMethod as Exclude<
          OfferChargeDto['paymentMethod'],
          'boleto'
        >,
        installments,
        card: input.card,
      }),
    ).catch(async (error: unknown) => {
      if (isDefinitiveDomRejection(error))
        await this.recoveryStep(input.recoveryToken, txId, 'CARD_DECLINED');
      throw error;
    });
    const cardStatus = mapGatewayStatus(result.status);
    const saved = await this.persist(
      { ...snapshot, domPaymentId: result.id },
      cardStatus,
      txId,
      result.pixContent ?? null,
      null,
    );
    if (cardStatus === TransactionStatus.FAILED)
      await this.recoveryStep(input.recoveryToken, txId, 'CARD_DECLINED');
    const metadata = (offer.metadata ?? {}) as Record<string, unknown>;
    return {
      id: result.id,
      transactionId: saved.id,
      chargeId: charge.id,
      status: result.status ?? 'pending',
      pixContent: result.pixContent ?? null,
      amount: chargedBaseCents / 100,
      baseAmount: chargedBaseCents / 100,
      pixelIds,
      redirectUrl: funnel
        ? null
        : (readOfferFulfillment(offer.fulfillment).redirectUrl ??
          (typeof metadata.redirectUrl === 'string'
            ? metadata.redirectUrl
            : null)),
    };
  }

  /**
   * Cupom no checkout público: valida contra o valor da venda (oferta + bumps escolhidos) e
   * devolve o desconto e o valor final, sem consumir o uso.
   */
  async validateVoucher(
    code: string,
    input: OfferValidateVoucherDto,
    now = new Date(),
  ) {
    const offer = await this.findCheckoutOffer(code, now);
    const bumps = await this.resolveBumps(offer, {
      bumpCodes: input.bumpCodes,
    } as OfferChargeDto);
    const itemsCents =
      offer.amountCents + bumps.reduce((n, b) => n + b.amountCents, 0);
    const quote = await this.quoteVoucher(
      offer,
      input.voucherCode,
      itemsCents,
      null,
      now,
    );
    return { ...quote, offerId: offer.id, offerCode: offer.code };
  }

  /** Recovery bookkeeping never fails a charge the gateway already answered. */
  private async recoveryStep(
    token: string | undefined,
    transactionId: string,
    step: string,
  ) {
    if (!token) return;
    await this.recoveryCarts
      ?.updateStep(transactionId, step)
      .catch(() => undefined);
  }

  private async findCheckoutOffer(code: string, now: Date) {
    const offer = await findOfferByCodeOrId(this.prisma, code);
    if (
      !offer ||
      !offer.isActive ||
      (offer.expiresAt && offer.expiresAt <= now)
    )
      throw new NotFoundException('Oferta não encontrada');
    return offer;
  }

  private async quoteVoucher(
    offer: Offer,
    voucherCode: string,
    amountCents: number,
    funnel: unknown,
    now: Date,
  ): Promise<OfferVoucherQuote> {
    if (funnel)
      throw new BadRequestException('Cupom não vale para upsell/downsell');
    const quote = await findOfferVoucherQuote(
      this.prisma as never,
      offer,
      voucherCode,
      amountCents,
      now,
    );
    if (quote.finalAmountCents <= 0)
      throw new BadRequestException(
        'O cupom não pode zerar a cobrança; use um desconto menor',
      );
    return quote;
  }

  /** Order bumps escolhidos: só os que o funil da oferta lista como BUMP ativos (`code` = id do produto). */
  private async resolveBumps(
    offer: Offer,
    input: OfferChargeDto,
  ): Promise<FunnelSale[]> {
    if (!input.bumpCodes?.length) return [];
    return chosenBumps(
      input,
      await loadFunnelSales(this.prisma, offer, 'BUMP'),
    );
  }

  /**
   * Valida upsell/downsell: o `:code` é o da oferta principal, `funnelProductId` o item do funil.
   * Exige o pedido principal pago, da mesma oferta e do mesmo comprador, e que o item ainda
   * não tenha sido comprado neste pedido.
   */
  private async resolveFunnel(
    offer: Offer,
    input: OfferChargeDto,
  ): Promise<{
    role: 'UPSELL' | 'DOWNSELL';
    parentChargeId: string;
    productId: string;
    name: string;
    amountCents: number;
    affiliateCode: string | null;
  }> {
    const parent = await this.prisma.charge.findUnique({
      where: { id: input.parentChargeId! },
    });
    // In a cart the paid order holds this offer among its items.
    const inCart = parent?.cartId
      ? await this.prisma.cartItem.findUnique({
          where: {
            cartId_offerId: { cartId: parent.cartId, offerId: offer.id },
          },
        })
      : null;
    if (
      !parent ||
      parent.status !== 'PAID' ||
      (parent.offerId !== offer.id && !inCart)
    )
      throw new BadRequestException('Pedido principal não aprovado');
    if (
      (parent.customerEmail ?? '').trim().toLowerCase() !==
      input.customerEmail.trim().toLowerCase()
    )
      throw new BadRequestException(
        'Pedido principal pertence a outro comprador',
      );
    const link = (await loadFunnelSales(this.prisma, offer)).find(
      (f) => f.productId === input.funnelProductId && f.role !== 'BUMP',
    );
    if (!link) throw new NotFoundException('Oferta não encontrada ou inativa');
    const already = await this.prisma.charge.count({
      where: {
        status: 'PAID',
        offerId: offer.id,
        AND: [
          { snapshot: { path: ['parentChargeId'], equals: parent.id } },
          { snapshot: { path: ['funnelProductId'], equals: link.productId } },
        ],
      },
    });
    if (already > 0)
      throw new BadRequestException(
        'Oferta pós-compra já adquirida neste pedido',
      );
    return {
      role: link.role as Extract<FulfillmentRole, 'UPSELL' | 'DOWNSELL'>,
      parentChargeId: parent.id,
      productId: link.productId,
      name: link.name,
      amountCents: link.amountCents,
      affiliateCode: inCart?.affiliateCode ?? null,
    };
  }

  /** Persiste o retorno do adquirente e acompanha a Charge no mesmo commit. */
  private persist(
    data: Record<string, unknown>,
    status: TransactionStatus,
    txId: string,
    pixContent: string | null,
    pixExpire: Date | null,
  ) {
    return this.prisma.$transaction(async (p) => {
      const row = await persistLinkCharge(
        p,
        { ...data, pixContent, pixExpire } as never,
        status,
        txId,
      );
      await markChargeSettled(p, row.id, status);
      return row;
    });
  }

  /** ID do link no adquirente; criado na primeira cobrança e guardado em ExternalRef. */
  private async gatewayLinkId(
    offer: Offer,
    acquirer: string,
    domToken: string,
    gateway: ReturnType<PaymentGatewayResolver['byAcquirer']>,
    cart: CartSale | null,
  ): Promise<string> {
    const target = { entityType: cart ? 'Cart' : 'Offer', entityId: offer.id };
    const known = await this.refs.externalIdFor(
      target,
      acquirer,
      'PAYMENT_LINK',
    );
    if (known) return known;
    const created = await gateway.createPaymentLink(
      domToken,
      offerGatewayLinkInput(offer),
    );
    try {
      await this.refs.link(acquirer, 'PAYMENT_LINK', created.id, target);
      return created.id;
    } catch (error) {
      // Corrida: outra primeira cobrança vinculou antes; usa o dela (o link extra fica órfão).
      const winner = await this.refs.externalIdFor(
        target,
        acquirer,
        'PAYMENT_LINK',
      );
      if (winner) return winner;
      throw error;
    }
  }
}
