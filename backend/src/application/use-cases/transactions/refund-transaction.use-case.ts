import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, TransactionStatus } from '@prisma/client';
import { canRefundTransaction } from './refund-permission';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { PaymentGatewayResolver } from '../../../infrastructure/http/payment-gateway.resolver';
import { toAcquirer } from '../../../core/services/acquirer.enum';

/**
 * Inicia o estorno (total ou parcial) na adquirente. Não mexe em carteira nem em status:
 * a adquirente informa o acumulado estornado (webhook/sincronização) e o fluxo existente
 * (`applyPartialRefund` / status REFUNDED) faz a reversão financeira de forma idempotente.
 */
@Injectable()
export class RefundTransactionUseCase {
  private readonly logger = new Logger(RefundTransactionUseCase.name);
  /** Evita duplo clique/requisições simultâneas na mesma transação (a DOM não aceita chave de idempotência). */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly gatewayResolver: PaymentGatewayResolver,
  ) {}

  async execute(input: {
    userId: string;
    role: string;
    id: string;
    amount?: number;
    reason?: string;
  }) {
    if (this.inFlight.has(input.id))
      throw new ConflictException('Já existe um estorno em andamento');
    this.inFlight.add(input.id);
    try {
      return await this.run(input);
    } finally {
      this.inFlight.delete(input.id);
    }
  }

  private async run(input: {
    userId: string;
    role: string;
    id: string;
    amount?: number;
    reason?: string;
  }) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        userId: true,
        platformTag: true,
        status: true,
        amount: true,
        refundedAmount: true,
        acquirer: true,
        domPaymentId: true,
        domTransactionId: true,
      },
    });
    if (!tx || !(await canRefundTransaction(this.prisma, input, tx)))
      throw new NotFoundException('Transação não encontrada');
    if (tx.status !== TransactionStatus.COMPLETED)
      throw new UnprocessableEntityException(
        'Só é possível estornar transações aprovadas',
      );

    const acquirer = toAcquirer(tx.acquirer);
    const gateway = this.gatewayResolver.byAcquirer(acquirer);
    if (
      !this.gatewayResolver.capabilitiesFor(acquirer).refund ||
      !gateway.refundTransaction
    )
      throw new UnprocessableEntityException(
        'A adquirente desta transação não suporta estorno pela SimIntPay',
      );

    const remaining = new Prisma.Decimal(tx.amount).minus(tx.refundedAmount);
    if (remaining.lte(0))
      throw new UnprocessableEntityException(
        'Transação já totalmente estornada',
      );
    const requested =
      input.amount == null ? remaining : new Prisma.Decimal(input.amount);
    if (requested.lte(0) || requested.decimalPlaces() > 2)
      throw new BadRequestException('Valor de estorno inválido');
    if (requested.gt(remaining))
      throw new BadRequestException(
        `Valor acima do saldo estornável (R$ ${remaining.toFixed(2)})`,
      );

    const token = process.env.DOM_TOKEN;
    const externalId = tx.domPaymentId ?? tx.domTransactionId;
    if (!token || !externalId)
      throw new UnprocessableEntityException(
        'Transação sem identificação na adquirente ou credencial ausente',
      );

    await gateway.refundTransaction(token, externalId, {
      // Total: omite o valor e a adquirente estorna o restante.
      amountCents:
        input.amount == null ? undefined : requested.mul(100).toNumber(),
      message: input.reason?.trim() || undefined,
    });
    this.logger.warn(
      `[Refund] user=${input.userId} tx=${tx.id} acquirer=${acquirer} valor=${requested.toFixed(2)} motivo=${input.reason ?? '-'}`,
    );
    return {
      status: 'OK',
      requestedAmount: requested.toFixed(2),
      remainingBefore: remaining.toFixed(2),
    };
  }
}
