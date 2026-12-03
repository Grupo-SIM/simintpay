import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { applyWalletEntry } from '../../../modules/wallet-ledger/wallet-ledger';
import type { CreateTransferDto } from '../../dtos/transfer/create-transfer.dto';
import {
  findTransferRecipient,
  isTransferableAccount,
} from './transfer-recipient';

const brl = (value: Prisma.Decimal) => value.toFixed(2).replace('.', ',');

/**
 * Transferência de saldo entre contas SimIntPay, sem taxa. Débito e crédito são lançamentos
 * `TRANSFER` do mesmo ledger, gravados na mesma transação; o saldo disponível do remetente
 * (saldo − bloqueado) é revalidado com as carteiras travadas.
 */
@Injectable()
export class CreateTransferUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(senderId: string, dto: CreateTransferDto) {
    const amount = new Prisma.Decimal(dto.valor).toDP(2);
    if (amount.lte(0)) {
      throw new UnprocessableEntityException(
        'Valor da transferência deve ser positivo',
      );
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const recipient = await findTransferRecipient(tx, dto.destinatario);
        if (!recipient || !isTransferableAccount(recipient)) {
          throw new NotFoundException('Conta de destino não encontrada');
        }
        if (recipient.id === senderId) {
          throw new UnprocessableEntityException(
            'Não é possível transferir para a própria conta',
          );
        }
        const sender = await tx.user.findUnique({
          where: { id: senderId },
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            isPurged: true,
          },
        });
        if (!sender || !isTransferableAccount(sender)) {
          throw new UnprocessableEntityException('Conta de origem inativa');
        }

        // Garante as duas carteiras e as trava em ordem de id (evita deadlock entre transferências cruzadas).
        await tx.wallet.upsert({
          where: { userId: recipient.id },
          update: {},
          create: { userId: recipient.id },
        });
        await tx.wallet.upsert({
          where: { userId: senderId },
          update: {},
          create: { userId: senderId },
        });
        const ids = [senderId, recipient.id].sort();
        for (const id of ids) {
          await tx.$executeRaw`SELECT 1 FROM "Wallet" WHERE "userId" = ${id} FOR UPDATE`;
        }

        const wallet = await tx.wallet.findUniqueOrThrow({
          where: { userId: senderId },
        });
        const available = new Prisma.Decimal(wallet.balance).sub(
          wallet.lockedBalance,
        );
        if (amount.gt(available.toDP(2))) {
          throw new UnprocessableEntityException(
            `Saldo insuficiente para transferir R$ ${brl(amount)}. Seu saldo disponível é R$ ${brl(Prisma.Decimal.max(0, available))}`,
          );
        }

        const transferId = crypto.randomUUID();
        const note = dto.descricao?.trim() || null;
        const metadata = { transferId, noFee: true };
        const debited = await applyWalletEntry(tx, {
          userId: senderId,
          action: 'TRANSFER_OUT',
          source: 'INTERNAL_TRANSFER',
          nature: 'TRANSFER',
          platformTag: null,
          balanceDelta: amount.neg(),
          description: `Transferência para ${recipient.name ?? recipient.email}${note ? ` — ${note}` : ''}`,
          metadata: { ...metadata, counterpartyUserId: recipient.id },
        });
        await applyWalletEntry(tx, {
          userId: recipient.id,
          action: 'TRANSFER_IN',
          source: 'INTERNAL_TRANSFER',
          nature: 'TRANSFER',
          platformTag: null,
          balanceDelta: amount,
          description: `Transferência de ${sender.name ?? sender.email}${note ? ` — ${note}` : ''}`,
          metadata: { ...metadata, counterpartyUserId: senderId },
        });

        return {
          transferId,
          recipientName: recipient.name,
          balanceAfter: debited,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return {
      data: {
        id: result.transferId,
        valor: amount.toNumber(),
        taxa: 0,
        destinatario: result.recipientName,
        saldoDisponivel: Number(
          Prisma.Decimal.max(
            0,
            new Prisma.Decimal(result.balanceAfter.balance).sub(
              result.balanceAfter.lockedBalance,
            ),
          ).toFixed(2),
        ),
      },
      message: 'Transferência realizada com sucesso',
    };
  }
}
