import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  canonicalPhone,
  isOptOutMessage,
  phoneHash,
  phoneVariants,
} from './cart-recovery.schedule';

export type WahaInbound = {
  externalId: string;
  phone: string;
  text: string;
  session?: string | null;
};

@Injectable()
export class WhatsAppWebhookService {
  private readonly logger = new Logger(WhatsAppWebhookService.name);

  constructor(private readonly prisma: PrismaService) {}

  async handleInbound(input: WahaInbound): Promise<{ handled: string }> {
    const phone = canonicalPhone(input.phone);
    if (phone.length < 10) return { handled: 'invalid_phone' };
    if (input.externalId) {
      const seen = await this.prisma.recoveryMessage.findFirst({
        where: { externalId: input.externalId },
        select: { id: true },
      });
      if (seen) return { handled: 'duplicate' };
    }
    const variants = phoneVariants(phone);
    const sequence = await this.prisma.recoverySequence.findFirst({
      where: {
        cart: { customerPhone: { in: variants } },
        state: { in: ['WAITING', 'ACTIVE', 'PAUSED', 'CONTROL'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    const optOut = isOptOutMessage(input.text);
    if (optOut) {
      await this.prisma.contactOptOut.upsert({
        where: { phoneHash: phoneHash(phone) },
        create: { phoneHash: phoneHash(phone), origin: 'whatsapp_reply' },
        update: {},
      });
      await this.prisma.recoverySequence.updateMany({
        where: {
          state: { in: ['WAITING', 'ACTIVE', 'PAUSED'] },
          cart: { customerPhone: { in: variants } },
        },
        data: {
          state: 'STOPPED',
          endedReason: 'opt_out',
          nextStepAt: null,
        },
      });
    }
    if (sequence) {
      try {
        await this.prisma.recoveryMessage.create({
          data: {
            sequenceId: sequence.id,
            direction: 'INBOUND',
            step: null,
            body: input.text.slice(0, 4000),
            state: 'RECEIVED',
            externalId: input.externalId || null,
            receivedAt: new Date(),
            attempts: 0,
          },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          return { handled: 'duplicate' };
        throw error;
      }
      if (!optOut)
        await this.prisma.recoverySequence.updateMany({
          where: { id: sequence.id, state: { in: ['ACTIVE', 'WAITING'] } },
          data: {
            state: 'PAUSED',
            endedReason: 'buyer_replied',
            nextStepAt: null,
            lastInboundAt: new Date(),
          },
        });
      else
        await this.prisma.recoverySequence.update({
          where: { id: sequence.id },
          data: { lastInboundAt: new Date() },
        });
    } else if (!optOut) {
      this.logger.log(
        `Mensagem recebida sem sequência ativa: ${phone.slice(-4)}`,
      );
    }
    return { handled: optOut ? 'opt_out' : 'paused' };
  }
}
