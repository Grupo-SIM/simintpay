import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  findTransferRecipient,
  isTransferableAccount,
  maskRecipientName,
} from './transfer-recipient';

/** Confirmação do destinatário antes de transferir: expõe só o nome parcialmente mascarado. */
@Injectable()
export class ResolveTransferRecipientUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(senderId: string, identifier: string) {
    const recipient = await findTransferRecipient(this.prisma, identifier);
    if (
      !recipient ||
      !isTransferableAccount(recipient) ||
      recipient.id === senderId
    ) {
      throw new NotFoundException('Conta de destino não encontrada');
    }
    return { data: { nome: maskRecipientName(recipient.name) } };
  }
}
