import { Optional } from '@nestjs/common';
import { ReconcilePendingTransactionsUseCase } from '../../application/use-cases/webhook/reconcile-pending-transactions.use-case';
import { ApiDomClient } from '../../infrastructure/http/api-dom.client';
import { deliveryProfile } from './delivery-profile';
import {
  PlatformMerchantProvisioning,
  type MerchantProvisionInput,
} from './platform-merchant-provisioning';
import { Prisma } from '@prisma/client';
import { coproductionOwnerNet } from '../coproduction/coproduction';
import { platformMerchant } from './platform-merchant-lookup';
import { PlatformPaymentLookup } from '../unified-platform/payments/platform-payment-lookup';
import { IntegrationFinanceService } from '../integrations/integration-finance.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { PlatformPaymentsService } from '../unified-platform/payments/platform-payments.service';
import { acquirerCostFloor } from '../financial-policy/acquirer-fees';
import { PlatformFinanceService } from '../unified-platform/finance/platform-finance.service';
import {
  CreatePlatformPaymentDto,
  QuotePlatformPaymentDto,
} from '../unified-platform/payments/platform-payment.dto';
import { platformFeeSchedule } from '../financial-policy/platform-fee-schedule';
import {
  getPlatformTaxaEffective,
  domCashbackReais,
} from '../platform-taxas/platform-taxas.store';
import { getEbookTaxaServico } from '../ebooksim/ebooksim.config';
import { PLATFORM_TAXA_DEFAULTS } from '../platform-taxas/platform-taxas.keys';
import {
  isPlatformScopedBalance,
  merchantDocumentBalance,
  merchantScopedBalance,
} from './platform-merchant-balance';
import type { PlatformContext } from './platform-context.service';

/** DOM statuses of a charge whose whole amount was already returned to the buyer. */
const REFUNDED_AT_DOM = new Set(['refunded', 'pending_refund']);

@Injectable()
export class PlatformMerchantsService {
  /** DOM takes no idempotency key: simultaneous requests for one payment must not both refund. */
  private readonly refunding = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PlatformPaymentsService,
    private readonly finance: PlatformFinanceService,
    @Optional()
    private readonly reconciler?: ReconcilePendingTransactionsUseCase,
    @Optional()
    private readonly dom?: ApiDomClient,
  ) {}
  private namespace(context: PlatformContext) {
    return `platform:${context.id}`;
  }

  async provision(
    context: PlatformContext,
    externalMerchantId: string,
    body: MerchantProvisionInput,
  ) {
    if (body.email !== undefined && context.tag !== 'EBOOK')
      throw new UnprocessableEntityException({
        code: 'PLATFORM_CAPABILITY_UNAVAILABLE',
        capability: 'merchant.account-creation',
      });
    let namespace = this.namespace(context);
    try {
      namespace = (await this.resolve(context, externalMerchantId))
        .integrationKey;
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- integrationKey is internal and must not leak
    const { integrationKey, ...result } =
      await new PlatformMerchantProvisioning(this.prisma).provision(
        namespace,
        externalMerchantId,
        body,
      );
    return result;
  }

  async resolve(context: PlatformContext, externalMerchantId: string) {
    return platformMerchant(this.prisma, context, externalMerchantId);
  }

  createPayment(
    context: PlatformContext,
    externalMerchantId: string,
    input: CreatePlatformPaymentDto,
  ) {
    return this.payments.createForMerchant(context, externalMerchantId, input);
  }
  quotePayment(
    context: PlatformContext,
    externalMerchantId: string,
    input: QuotePlatformPaymentDto,
  ) {
    return this.payments.quoteForMerchant(context, externalMerchantId, input);
  }
  async summary(
    context: PlatformContext,
    externalMerchantId: string,
    document?: { value: string; includeUnattributed?: boolean },
  ) {
    const merchant = await this.resolve(context, externalMerchantId);
    const { feePolicy, ...processing } = await new IntegrationFinanceService(
      this.prisma,
    ).summary(merchant.integrationKey, externalMerchantId, true, document);
    const wallet = await this.finance.summary({
      ...context,
      ownerUserId: merchant.userId,
    });
    const scoped = document
      ? await this.documentSummary(context, merchant.userId, document)
      : isPlatformScopedBalance(context.tag)
        ? await this.scopedSummary(context, merchant.userId)
        : {};
    return {
      ...wallet,
      ...processing,
      feePolicy: {
        fixedCents: feePolicy.fixedCents,
        rate: new Prisma.Decimal(feePolicy.percentBasisPoints)
          .div(10000)
          .toNumber(),
      },
      walletScope: 'merchant-user',
      ...scoped,
    };
  }
  /** Balance of a single CPF/CNPJ: only what that document earned, net of its own withdrawals and reservations. */
  private async documentSummary(
    context: PlatformContext,
    userId: string,
    document: { value: string; includeUnattributed?: boolean },
  ) {
    const { attributed, available } = await this.prisma.$transaction((tx) =>
      merchantDocumentBalance(tx, context, userId, document),
    );
    return {
      walletScope: 'merchant-document',
      earnedCents: attributed.earnedCents,
      withdrawnGrossCents: attributed.withdrawnGrossCents,
      balanceCents: attributed.balanceCents,
      lockedBalanceCents: attributed.pendingWithdrawalsGrossCents,
      availableBalanceCents: this.finance.cents(available),
    };
  }
  /**
   * The seller wallet is shared by all of a seller's platforms; on scoped platforms the balance shown and
   * withdrawable is only what this platform earned (net of its own withdrawals and reservations).
   */
  private async scopedSummary(context: PlatformContext, userId: string) {
    const scoped = await this.prisma.$transaction((tx) =>
      merchantScopedBalance(tx, context, userId),
    );
    const { attributed } = scoped;
    return {
      walletScope: 'merchant-platform',
      poolBalanceCents: this.finance.cents(scoped.poolBalance),
      poolAvailableBalanceCents: this.finance.cents(scoped.poolAvailable),
      earnedCents: attributed.earnedCents,
      withdrawnGrossCents: attributed.withdrawnGrossCents,
      balanceCents: attributed.balanceCents,
      lockedBalanceCents: attributed.pendingWithdrawalsGrossCents,
      availableBalanceCents: this.finance.cents(scoped.available),
      historicalAttributionComplete: attributed.historicalAttributionComplete,
    };
  }
  async paymentAttempt(
    context: PlatformContext,
    externalMerchantId: string,
    key: string,
  ) {
    const result = await this.payments.readByKey(
      context,
      externalMerchantId,
      key,
    );
    return this.payment(context, externalMerchantId, result.transactionId);
  }
  async payment(
    context: PlatformContext,
    externalMerchantId: string,
    paymentId: string,
  ) {
    const merchant = await this.resolve(context, externalMerchantId);
    const payment = await new PlatformPaymentLookup(this.prisma).find(
      context,
      paymentId,
      merchant.userId,
    );
    if (!payment) throw new NotFoundException('Pagamento não encontrado');
    if (
      context.delivery &&
      this.reconciler &&
      ['DRAFT', 'PENDING'].includes(payment.status) &&
      payment.externalPaymentId
    ) {
      const { token } = await deliveryProfile(this.prisma, context);
      const remote = await this.reconciler.reconcilePayment(
        payment.externalPaymentId,
        merchant.userId,
        token,
      );
      payment.status = remote.status as typeof payment.status;
    }
    return {
      transactionId: payment.id,
      paymentId: payment.externalPaymentId,
      status: payment.status,
      amountCents: this.finance.cents(payment.amount),
      totalAmountCents: this.finance.cents(payment.amount),
      netAmountCents:
        payment.netAmount == null
          ? null
          : this.finance.cents(payment.netAmount),
      coproductionCents: this.coproductionCents(payment),
      pixContent: payment.pixContent,
      qrCode: payment.pixQrCode,
      pixExpire: payment.pixExpire,
    };
  }
  /**
   * Cancels a pending PIX so the buyer can pay another way. The status is checked at the acquirer first: a PIX
   * already paid is returned as COMPLETED and left alone.
   */
  async cancelPayment(
    context: PlatformContext,
    externalMerchantId: string,
    paymentId: string,
  ) {
    const current = await this.payment(context, externalMerchantId, paymentId);
    if (current.status !== 'PENDING') return current;
    const canceled = await this.prisma.$transaction(async (tx) => {
      // Status CAS: a settlement arriving in between wins.
      const changed = await tx.transaction.updateMany({
        where: {
          id: current.transactionId,
          status: 'PENDING',
          paymentMethod: 'PIX',
          settlementBasis: 'FINAL_NET',
        },
        data: {
          status: 'FAILED',
          previousStatus: 'PENDING',
          canceledAt: new Date(),
        },
      });
      if (changed.count)
        await tx.transactionStatusHistory.create({
          data: {
            transactionId: current.transactionId,
            fromStatus: 'PENDING',
            toStatus: 'FAILED',
            metadata: { reason: 'canceled-by-integrator' },
          },
        });
      return changed.count === 1;
    });
    const result = await this.payment(context, externalMerchantId, paymentId);
    if (!canceled && result.status === 'PENDING')
      throw new ConflictException('Este pagamento não pode ser cancelado');
    return result;
  }
  /**
   * Refunds a paid Delivery charge at DOM, in full or in part. Wallet and status are untouched here: the acquirer
   * notification reverses them. A charge already refunded in full answers success, so a timed out request can be
   * repeated.
   */
  async refundPayment(
    context: PlatformContext,
    externalMerchantId: string,
    paymentId: string,
    input: { amountCents?: number; reason?: string } = {},
  ) {
    const { amountCents } = input;
    if (
      amountCents !== undefined &&
      (!Number.isSafeInteger(amountCents) || amountCents < 1)
    )
      throw new BadRequestException('Valor de estorno inválido');
    const { token } = await deliveryProfile(this.prisma, context);
    const merchant = await this.resolve(context, externalMerchantId);
    const payment = await new PlatformPaymentLookup(this.prisma).find(
      context,
      paymentId,
      merchant.userId,
    );
    if (!payment) throw new NotFoundException('Pagamento não encontrado');
    const reference = payment.domPaymentId ?? payment.domTransactionId;
    const result = { transactionId: payment.id, paymentId: reference };
    if (payment.status === 'REFUNDED') return result;
    if (payment.status !== 'COMPLETED')
      throw new ConflictException(
        'Só é possível estornar pagamentos aprovados',
      );
    if (!this.dom || !reference)
      throw new UnprocessableEntityException(
        'Pagamento sem identificação na adquirente',
      );
    const remainingCents = this.finance.cents(
      payment.amount.sub(payment.refundedAmount),
    );
    if (this.refunding.has(payment.id))
      throw new ConflictException('Já existe um estorno em andamento');
    this.refunding.add(payment.id);
    try {
      const remote = (await this.dom.getDomTransactionDetail(
        token,
        reference,
      )) as { order?: { type?: string } };
      if (REFUNDED_AT_DOM.has(String(remote.order?.type).toLowerCase()))
        return result;
      if (amountCents !== undefined && amountCents > remainingCents)
        throw new ConflictException('Valor acima do saldo estornável');
      await this.dom.refundTransaction(token, reference, {
        // Full refund: DOM returns whatever is left when the amount is omitted.
        amountCents: amountCents === remainingCents ? undefined : amountCents,
        message: input.reason?.trim() || undefined,
      });
      return result;
    } finally {
      this.refunding.delete(payment.id);
    }
  }
  /** Partners' frozen share of the net amount; zero without coproduction or before the net is known. */
  private coproductionCents(payment: {
    financialSnapshot: Prisma.JsonValue | null;
    netAmount: Prisma.Decimal | null;
  }) {
    if (payment.netAmount == null) return 0;
    return payment.netAmount
      .sub(coproductionOwnerNet(payment.financialSnapshot, payment.netAmount))
      .mul(100)
      .round()
      .toNumber();
  }
  /** Merchant-scoped ledger rows (same visibility and platform-tag rules as the owner report), in cents. */
  async transactions(
    context: PlatformContext,
    externalMerchantId: string,
    query: {
      page?: number;
      limit?: number;
      startDate?: string;
      endDate?: string;
      status?: string;
      description?: string;
    },
  ) {
    const merchant = await this.resolve(context, externalMerchantId);
    // Legacy clients send the literal ALL to mean "no filter".
    const all = (value?: string) =>
      !value || value.toUpperCase() === 'ALL' ? undefined : value;
    const result = await this.finance.transactions(
      { ...context, ownerUserId: merchant.userId },
      {
        page: query.page,
        limit: query.limit,
        startDate: all(query.startDate),
        endDate: all(query.endDate),
        status: all(query.status)?.toUpperCase(),
        search: all(query.description),
      },
    );
    const serviceFeeCentsAt = (at: Date) =>
      this.finance.cents(this.serviceFee(context.tag, at));
    return {
      ...result,
      data: result.data.map((row) => {
        const commission = /\[AFFILIATE_COMMISSION\]/i.test(
          row.description ?? '',
        );
        const feeCents = commission
          ? 0
          : serviceFeeCentsAt(new Date(row.createdAt));
        return {
          ...row,
          transactionFeeCents: feeCents,
          sellerNetCents: row.netAmountCents - feeCents,
        };
      }),
    };
  }
  /** Per-sale service fee (R$): EBOOK no longer charges it for sales created after its cutoff. */
  private serviceFee(tag: string, at: Date) {
    return tag === 'EBOOK'
      ? getEbookTaxaServico(at)
      : getPlatformTaxaEffective(
          tag,
          'TAXA_SERVICO',
          PLATFORM_TAXA_DEFAULTS.TAXA_SERVICO,
        );
  }

  /** Fees the seller really pays: withdrawal policy, per-transaction fees and the per-modality schedule. */
  async fees(context: PlatformContext, externalMerchantId: string) {
    await this.resolve(context, externalMerchantId);
    const schedule = await platformFeeSchedule(this.prisma, context.tag);
    return {
      unit: 'cents',
      withdrawal: this.finance.withdrawalPolicy(context.tag),
      transaction: {
        serviceFeeCents: this.finance.cents(
          this.serviceFee(context.tag, new Date()),
        ),
        fixedFeeCents: this.finance.cents(
          getPlatformTaxaEffective(
            context.tag,
            'TAXA_FIXA_TRANSACAO',
            PLATFORM_TAXA_DEFAULTS.TAXA_FIXA_TRANSACAO,
          ),
        ),
        cashbackCents: this.finance.cents(domCashbackReais(context.tag)),
      },
      ...schedule,
    };
  }
  /** Ledger entry (pending sale or affiliate commission) attributed to this merchant's account. */
  async importEntry(
    context: PlatformContext,
    externalMerchantId: string,
    body: Record<string, unknown>,
  ) {
    if (context.tag !== 'EBOOK')
      throw new UnprocessableEntityException({
        code: 'PLATFORM_CAPABILITY_UNAVAILABLE',
        capability: 'ledger.import',
      });
    const merchant = await this.resolve(context, externalMerchantId);
    return this.finance.importEntry(context, body, merchant.userId, {
      merchant: true,
    });
  }
  async withdrawals(
    context: PlatformContext,
    externalMerchantId: string,
    page = 1,
    limit = 20,
  ) {
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw new BadRequestException('Paginação inválida');
    const merchant = await this.resolve(context, externalMerchantId);
    const result = await new IntegrationFinanceService(
      this.prisma,
    ).listWithdrawals(merchant.integrationKey, externalMerchantId, page, limit);
    return {
      unit: 'cents',
      data: result.items.map(({ netAmountCents, ...row }) => ({
        ...row,
        requestId: this.clientRequestId(context, merchant.id, row.requestId),
        amountCents: netAmountCents,
      })),
      meta: {
        page,
        limit,
        total: result.meta.totalItems,
        totalPages: result.meta.totalPages,
      },
    };
  }
  async withdrawal(
    context: PlatformContext,
    externalMerchantId: string,
    withdrawalId: string,
  ) {
    const merchant = await this.resolve(context, externalMerchantId);
    const { netAmountCents, ...row } = await new IntegrationFinanceService(
      this.prisma,
    ).getWithdrawal(merchant.integrationKey, externalMerchantId, withdrawalId);
    return {
      unit: 'cents',
      ...row,
      requestId: this.clientRequestId(context, merchant.id, row.requestId),
      amountCents: netAmountCents,
    };
  }
  /** Stored receipt reference of a withdrawal this merchant made on this platform. */
  async withdrawalReceiptRef(
    context: PlatformContext,
    externalMerchantId: string,
    withdrawalId: string,
  ) {
    const merchant = await this.resolve(context, externalMerchantId);
    return new IntegrationFinanceService(this.prisma).withdrawalReceiptRef(
      merchant.integrationKey,
      externalMerchantId,
      withdrawalId,
    );
  }
  /** Custo global das adquirentes ativas (ONLINE): piso das taxas cobradas de qualquer lojista. */
  async acquirerCosts(context: PlatformContext, externalMerchantId: string) {
    await this.resolve(context, externalMerchantId);
    return { costs: await acquirerCostFloor(this.prisma, context.tag) };
  }
  async quote(
    context: PlatformContext,
    externalMerchantId: string,
    amountCents: number,
  ) {
    await this.resolve(context, externalMerchantId);
    return new IntegrationFinanceService(this.prisma).quote(
      amountCents,
      context.tag,
    );
  }
  async reconcile(
    context: PlatformContext,
    externalMerchantId: string,
    paymentIds: string[],
    dryRun: boolean,
  ) {
    if (
      !Array.isArray(paymentIds) ||
      paymentIds.length > 500 ||
      paymentIds.some((id) => typeof id !== 'string' || !id.trim()) ||
      typeof dryRun !== 'boolean'
    )
      throw new BadRequestException('Contrato inválido');
    const merchant = await this.resolve(context, externalMerchantId);
    return new IntegrationFinanceService(this.prisma).reconcilePayments(
      merchant.integrationKey,
      externalMerchantId,
      paymentIds,
      dryRun,
    );
  }
  private clientRequestId(
    context: PlatformContext,
    merchantId: string,
    key: string | null,
  ) {
    const prefix = `platform:${context.id}:${merchantId}:`;
    return key?.startsWith(prefix) ? key.slice(prefix.length) : key;
  }
  async withdraw(
    context: PlatformContext,
    externalMerchantId: string,
    body: { amountCents: number; pixKey: string; idempotencyKey: string },
    document?: { value: string; includeUnattributed?: boolean },
  ) {
    const merchant = await this.resolve(context, externalMerchantId);
    const result = await this.finance.requestWithdrawal(
      context,
      body,
      merchant,
      document,
    );
    const row = await this.prisma.withdrawRequest.findUniqueOrThrow({
      where: { id: result.id },
    });
    return {
      ...result,
      pixKey: row.pixKey,
      rejectionReason: row.rejectionReason,
      requestId: body.idempotencyKey,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
