import { loadSaleCosts } from '../../../modules/sale-costs/sale-costs';
import {
  acquirerCostReais,
  cashbackCostReais,
} from '../../helpers/acquirer-cost.helper';
import { canRefundTransaction } from './refund-permission';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TransactionStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { stripInternalTags } from '../../utils/internal-tags.util';
import {
  getPlatformTaxaEffective,
  domCashbackReais,
} from '../../../modules/platform-taxas/platform-taxas.store';
import { PLATFORM_TAXA_DEFAULTS } from '../../../modules/platform-taxas/platform-taxas.keys';
import {
  estimateDomFeeReais,
  platformTaxaTagFromText,
} from '../../helpers/dom-fee-estimate.helper';
import { isPixLikePayment } from '../../helpers/platform-fee-split.helper';
import { PaymentGatewayResolver } from '../../../infrastructure/http/payment-gateway.resolver';
import { toAcquirer } from '../../../core/services/acquirer.enum';
import {
  affiliateOrder,
  transactionAffiliateInfo,
} from '../../../modules/affiliate/affiliate-view';
import { transactionCoproductionInfo } from '../../../modules/coproduction/coproduction-view';

/** Refunded and remaining values; owner-facing, never exposes acquirer cost or margins. */
function partialRefundSummary(tx: {
  status: TransactionStatus;
  amount: Prisma.Decimal;
  netAmount: Prisma.Decimal | null;
  refundedAmount: Prisma.Decimal;
  refundedNetAmount: Prisma.Decimal;
}) {
  // Legacy fully refunded rows predate the refunded columns: treat as fully refunded.
  const legacyFull =
    tx.status === TransactionStatus.REFUNDED && tx.refundedAmount.isZero();
  const refundedAmount = legacyFull ? tx.amount : tx.refundedAmount;
  const refundedNetAmount = legacyFull
    ? new Prisma.Decimal(tx.netAmount ?? 0)
    : tx.refundedNetAmount;
  const remaining = (total: Prisma.Decimal | null, refunded: Prisma.Decimal) =>
    Prisma.Decimal.max(new Prisma.Decimal(total ?? 0).minus(refunded), 0);
  return {
    refundedAmount: refundedAmount.toFixed(2),
    refundedNetAmount: refundedNetAmount.toFixed(2),
    remainingAmount: remaining(tx.amount, refundedAmount).toFixed(2),
    remainingNetAmount: remaining(tx.netAmount, refundedNetAmount).toFixed(2),
  };
}

@Injectable()
export class GetTransactionDetailsUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gatewayResolver: PaymentGatewayResolver,
  ) {}

  private mapStatusToLabel(status: TransactionStatus): string {
    switch (status) {
      case TransactionStatus.COMPLETED:
        return 'Aprovado';
      case TransactionStatus.REFUNDED:
        return 'Estornado';
      case TransactionStatus.CHARGEBACK:
        return 'Chargeback';
      case TransactionStatus.FAILED:
        return 'Recusado';
      case TransactionStatus.EXPIRED:
        return 'Expirado';
      case TransactionStatus.IN_MEDIATION:
        return 'Em mediação';
      case TransactionStatus.PENDING_REFUND:
        return 'Estorno pendente';
      case TransactionStatus.PENDING:
        return 'Pendente';
      default:
        return 'Rascunho';
    }
  }

  private mapStatusToType(status: TransactionStatus): string {
    switch (status) {
      case TransactionStatus.COMPLETED:
        return 'approved';
      case TransactionStatus.REFUNDED:
        return 'refunded';
      case TransactionStatus.CHARGEBACK:
        return 'chargeback';
      case TransactionStatus.FAILED:
        return 'failed';
      case TransactionStatus.EXPIRED:
        return 'expired';
      case TransactionStatus.PENDING:
        return 'pending';
      default:
        return 'draft';
    }
  }

  /** Format a UTC Date as BRT (UTC-3) string "YYYY-MM-DD HH:MM:SS" */
  private toBRT(date: Date): string {
    const brt = new Date(date.getTime() - 3 * 60 * 60 * 1000);
    return brt.toISOString().replace('T', ' ').slice(0, 19);
  }

  private fixedFees(): {
    transactionFixedFee: number;
    cashbackFee: number;
    total: number;
  } {
    const fixedTx = getPlatformTaxaEffective(
      'GLOBAL',
      'TAXA_FIXA_TRANSACAO',
      PLATFORM_TAXA_DEFAULTS.TAXA_FIXA_TRANSACAO,
    );
    const fixedCashback = domCashbackReais();
    return {
      transactionFixedFee: fixedTx,
      cashbackFee: fixedCashback,
      total: fixedTx + fixedCashback,
    };
  }

  private applyFixedFeesToOrder(order: any): any {
    const total = Number(order?.total ?? 0);
    let mdr = Number(order?.mdr_value ?? 0);
    const installmentFee = Number(order?.fee_installment_value ?? 0);
    const itemsFirstName =
      Array.isArray(order?.items) && order.items.length > 0
        ? String(order.items[0]?.name ?? '')
        : '';
    const tenantTag = platformTaxaTagFromText(itemsFirstName);
    if (mdr <= 0 && installmentFee <= 0) {
      mdr = estimateDomFeeReais({
        amountReais: total,
        paymentMethod: String(order?.type_payment ?? ''),
        installments: Number(order?.installments ?? order?.parcelas ?? 1) || 1,
        tenantTag,
      });
    }
    const {
      transactionFixedFee,
      cashbackFee,
      total: minPlatformFee,
    } = this.fixedFees();
    const L = getPlatformTaxaEffective(
      tenantTag,
      'LIQUIDEZ',
      PLATFORM_TAXA_DEFAULTS.LIQUIDEZ,
    );
    const typePay = String(order?.type_payment ?? '');
    const pix = isPixLikePayment(typePay);
    const domInstallSum = mdr + installmentFee;
    const dom2 = Number(domInstallSum.toFixed(2));

    let totalFee: number;
    let totalLiquid: number;
    let taxaVendedor: number;

    if (pix) {
      const taxaPlataformaPct = Math.max(0, total * (1 - L));
      const platformFee = taxaPlataformaPct + minPlatformFee;
      totalFee = Number((dom2 + platformFee).toFixed(2));
      totalLiquid = Number((total - totalFee).toFixed(2));
      taxaVendedor = Number(
        Math.max(0, taxaPlataformaPct + installmentFee).toFixed(2),
      );
    } else {
      const existingTotalFee = Number(order?.fee_total_value ?? 0);
      const currentPlatformFee = Math.max(
        0,
        existingTotalFee - mdr - installmentFee,
      );
      const platformFee = Math.max(currentPlatformFee, minPlatformFee);
      totalFee = Number((mdr + installmentFee + platformFee).toFixed(2));
      totalLiquid = Number((total - totalFee).toFixed(2));
      taxaVendedor = Number(
        Math.max(0, installmentFee + platformFee - minPlatformFee).toFixed(2),
      );
    }

    const taxaDomTotal = dom2;
    /** P&L do master: Taxa Vendedor − (DOM + taxa fixa + cashback). */
    const lucroMaster = Number(
      (taxaVendedor - taxaDomTotal - transactionFixedFee - cashbackFee).toFixed(
        2,
      ),
    );

    return {
      ...order,
      fee_total_value: totalFee,
      total_liquid: totalLiquid,
      valor_bruto_venda: Number(total.toFixed(2)),
      taxa_dom: taxaDomTotal,
      taxa_vendedor: taxaVendedor,
      taxa_fixa_transacao: Number(transactionFixedFee.toFixed(2)),
      taxa_cashback: Number(cashbackFee.toFixed(2)),
      valor_liquido_vendedor: totalLiquid,
      lucro_master: lucroMaster,
    };
  }

  private buildFallbackOrder(tx: any): object {
    const amount = Number(tx.amount ?? 0);
    const netAmount = Number(tx.netAmount ?? 0);
    // Prefer stored totalFee; calculate from amount-netAmount as fallback
    const totalFee =
      Number(tx.totalFee ?? 0) || Math.max(0, amount - netAmount);
    const domFee = Number(tx.acquirerFee ?? 0);

    const historicStatus = tx.statusHistory?.length
      ? tx.statusHistory.map((h: any) => ({
          status: this.mapStatusToLabel(h.toStatus),
          type: this.mapStatusToType(h.toStatus),
          date: this.toBRT(h.createdAt),
          color:
            h.toStatus === TransactionStatus.COMPLETED ? '#40a083' : '#3fa0e5',
        }))
      : [
          {
            status: 'Pendente',
            type: 'pending',
            date: this.toBRT(tx.createdAt),
            color: '#3fa0e5',
          },
          ...(tx.status === TransactionStatus.COMPLETED
            ? [
                {
                  status: 'Aprovado',
                  type: 'approved',
                  date: this.toBRT(tx.updatedAt),
                  color: '#40a083',
                },
              ]
            : []),
        ];

    return this.applyFixedFeesToOrder({
      order_id: tx.domPaymentId ?? tx.id,
      id_transaction: tx.domTransactionId ?? tx.id,
      type: this.mapStatusToType(tx.status),
      type_payment:
        tx.paymentMethod === 'CREDIT_CARD' ? 'Cartão de Crédito' : 'PIX',
      date_register: this.toBRT(tx.createdAt),
      origin: 'SimPay',
      total: amount,
      total_liquid: netAmount,
      fee_total_value: totalFee,
      mdr_value: domFee,
      fee_installment_value: 0,
      client_name: tx.customerName ?? '',
      client_document: tx.customerDocument ?? '',
      client_phone: tx.customerPhone ?? '',
      client_email: tx.customerEmail ?? '',
      paid_date:
        tx.status === TransactionStatus.COMPLETED
          ? this.toBRT(tx.updatedAt)
          : null,
      msg_3ds: null,
      pix_content: tx.pixContent ?? null,
      items: [
        {
          name: stripInternalTags(tx.description) ?? 'Produto',
          quant: 1,
          price: amount,
        },
      ],
      historic_status: historicStatus,
    });
  }

  /** Coprodutores veem a transação completa, somente leitura; `coproducao` identifica o papel. */
  async execute(input: { userId: string; role: string; id: string }) {
    const loaded = await this.load(input);
    const tx = await this.prisma.transaction.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        userId: true,
        financialSnapshot: true,
        platformTag: true,
        acquirer: true,
        totalFee: true,
        acquirerFee: true,
        netAmount: true,
        status: true,
        amount: true,
        refundedAmount: true,
        refundedNetAmount: true,
        offerId: true,
        createdAt: true,
      },
    });
    const settled = this.withStoredAmounts((loaded as any).order, tx);
    const detail =
      input.role === 'ADMIN'
        ? { ...loaded, order: settled }
        : { ...loaded, order: this.toCustomerOrder(settled) };
    const coproducao = tx
      ? ((
          await transactionCoproductionInfo(this.prisma, input.userId, [tx])
        ).get(tx.id) ?? null)
      : null;
    const afiliacao = tx
      ? ((await transactionAffiliateInfo(this.prisma, input.userId, [tx])).get(
          tx.id,
        ) ?? null)
      : null;
    // Afiliado puro: só a própria comissão, sem comprador nem financeiro do dono.
    if (
      input.role !== 'ADMIN' &&
      afiliacao?.role === 'AFFILIATE' &&
      !coproducao
    )
      return {
        status: 'OK',
        order: affiliateOrder(settled),
        platformTag: tx?.platformTag ?? null,
        acquirer: null,
        coproducao: null,
        afiliacao,
      };
    const recoveryAllocations =
      tx && input.role !== 'AFFILIATE'
        ? await this.prisma.recoveryAllocation.findMany({
            where: { transactionId: tx.id },
            select: {
              amount: true,
              reversedAmount: true,
              state: true,
              shareBps: true,
            },
          })
        : [];
    const recuperacao = recoveryAllocations.length
      ? {
          valor: recoveryAllocations.reduce(
            (sum, row) => sum + Number(row.amount),
            0,
          ),
          estornado: recoveryAllocations.reduce(
            (sum, row) => sum + Number(row.reversedAmount),
            0,
          ),
          estado: [
            ...new Set(recoveryAllocations.map((row) => row.state)),
          ].join('/'),
          percentualBps: recoveryAllocations[0].shareBps,
        }
      : null;
    const refund = tx ? partialRefundSummary(tx) : null;
    const saleCosts = tx
      ? ((await loadSaleCosts(this.prisma, [tx])).get(tx.id) ?? null)
      : null;
    // Estorno iniciado na SimIntPay: admin ou dono da venda/plataforma (nunca coprodutor/afiliado).
    const refundable =
      tx != null &&
      (await canRefundTransaction(this.prisma, input, tx)) &&
      tx.status === TransactionStatus.COMPLETED &&
      this.gatewayResolver.capabilitiesFor(toAcquirer(tx.acquirer)).refund &&
      tx.amount.minus(tx.refundedAmount).gt(0);
    return {
      ...detail,
      refundable,
      refund,
      saleCosts,
      platformTag: tx?.platformTag ?? null,
      acquirer: tx?.acquirer ?? null,
      coproducao,
      afiliacao,
      recuperacao,
    };
  }

  /**
   * A lista exibe os valores gravados na transação; o detalhe precisa bater com eles.
   * Custo da adquirente = domFee; adicional SimIntPay = totalFee − domFee, do qual
   * é o lucro. Taxa fixa já está contida no valor gravado; o cashback só é separado (taxa_cashback)
   * nas vendas com taxa alvo, onde fica fora da adquirente e é descontado da margem.
   */
  private withStoredAmounts(
    order: any,
    tx: {
      totalFee: Prisma.Decimal;
      acquirerFee: Prisma.Decimal;
      financialSnapshot: Prisma.JsonValue;
      netAmount: Prisma.Decimal | null;
    } | null,
  ): any {
    if (!order || !tx || Number(tx.totalFee) <= 0 || tx.netAmount == null) {
      return order;
    }
    const totalFee = Number(tx.totalFee);
    const domFee = acquirerCostReais(tx);
    const net = Number(tx.netAmount);
    const cashback = cashbackCostReais(tx);
    // Margem real da SimIntPay: pode ser negativa (a SimIntPay absorve custo acima da taxa alvo).
    const profit = Number((totalFee - domFee - cashback).toFixed(2));
    return {
      ...order,
      fee_total_value: totalFee,
      total_liquid: net,
      valor_liquido_vendedor: net,
      taxa_dom: domFee,
      taxa_vendedor: profit,
      taxa_fixa_transacao: 0,
      taxa_cashback: cashback,
      lucro_master: profit,
    };
  }

  /**
   * Clientes só enxergam o universo SimIntPay: campos próprios da adquirente
   * (taxa/MDR, 3DS, lucro master) e qualquer campo cru do gateway ficam de fora.
   */
  private toCustomerOrder(order: any): any {
    if (!order) return order;
    const allowed = [
      'client_document',
      'client_email',
      'client_name',
      'client_phone',
      'date_register',
      'fee_total_value',
      'historic_status',
      'id_transaction',
      'items',
      'origin',
      'paid_date',
      'pix_content',
      'taxa_cashback',
      'taxa_fixa_transacao',
      'taxa_vendedor',
      'total',
      'total_liquid',
      'type',
      'type_payment',
      'valor_bruto_venda',
      'valor_liquido_vendedor',
    ];
    return Object.fromEntries(
      allowed.filter((k) => k in order).map((k) => [k, order[k]]),
    );
  }

  private async load(input: { userId: string; role: string; id: string }) {
    // 1. Find local transaction
    const tx = await this.prisma.transaction.findFirst({
      where: {
        id: input.id,
        ...(input.role === 'ADMIN'
          ? {}
          : {
              OR: [
                { userId: input.userId },
                { coproductionAllocations: { some: { userId: input.userId } } },
                { affiliateAllocations: { some: { userId: input.userId } } },
                {
                  marginAffiliateAllocations: {
                    some: { userId: input.userId },
                  },
                },
              ],
            }),
      },
      include: {
        statusHistory: { orderBy: { createdAt: 'asc' } },
        user: { select: { role: true } },
      },
    });

    if (!tx) {
      throw new NotFoundException(`Transação ${input.id} não encontrada.`);
    }

    // 2. Try Dom API using all available IDs
    const domToken = process.env.DOM_TOKEN;
    const domIdsToTry = [tx.domPaymentId, tx.domTransactionId].filter(
      Boolean,
    ) as string[];

    if (domToken && domIdsToTry.length > 0) {
      const gateway = this.gatewayResolver.byAcquirer(toAcquirer(tx.acquirer));
      for (const domId of domIdsToTry) {
        try {
          const detail = await gateway.getDomTransactionDetail(domToken, domId);
          // DOM /front-store/transaction retorna { order: {...}, reasons: [...] } sem status: 'OK'
          if (detail?.order) {
            // Cache mdr_value in domFee column for future fallbacks
            const mdrVal = Number(detail.order.mdr_value ?? 0);
            // `mdr_value` é só o percentual (sem taxa fixa): nunca sobrescreve o custo realizado no snapshot.
            const hasRealizedCost =
              typeof (
                tx.financialSnapshot as {
                  acquirerCost?: { realizedCents?: unknown };
                } | null
              )?.acquirerCost?.realizedCents === 'number';
            if (mdrVal > 0 && !hasRealizedCost) {
              this.prisma.transaction
                .update({
                  where: { id: tx.id },
                  data: { acquirerFee: new Prisma.Decimal(mdrVal) },
                })
                .catch(() => {});
            }
            // API real não retorna status_history — injetar do banco local
            if (!detail.order.historic_status?.length) {
              detail.order.historic_status = tx.statusHistory?.length
                ? tx.statusHistory.map((h: any) => ({
                    status: this.mapStatusToLabel(h.toStatus),
                    type: this.mapStatusToType(h.toStatus),
                    date: this.toBRT(h.createdAt),
                    color:
                      h.toStatus === TransactionStatus.COMPLETED
                        ? '#40a083'
                        : '#3fa0e5',
                  }))
                : [
                    {
                      status: 'Pendente',
                      type: 'pending',
                      date: this.toBRT(tx.createdAt),
                      color: '#3fa0e5',
                    },
                    ...(tx.status === TransactionStatus.COMPLETED
                      ? [
                          {
                            status: 'Aprovado',
                            type: 'approved',
                            date: this.toBRT(tx.updatedAt),
                            color: '#40a083',
                          },
                        ]
                      : []),
                  ];
            }
            detail.order = this.applyFixedFeesToOrder(detail.order);
            return detail;
          }
        } catch {
          // try next id
        }
      }
    }
    // 3. Fallback: build from local DB
    return { status: 'OK', order: this.buildFallbackOrder(tx) };
  }
}
