import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import type { ListRecoveryCartsQueryDto } from './cart-recovery.dto';
import { canonicalPhone } from './cart-recovery.schedule';
import { FixedTextSalesAgent } from './sales-agent';

type Actor = { userId: string; isAdmin: boolean };

function serializeSequence(
  sequence: Prisma.RecoverySequenceGetPayload<{
    include: {
      cart: true;
      messages: { orderBy: { createdAt: 'asc' } };
    };
  }>,
) {
  return {
    id: sequence.id,
    state: sequence.state,
    nextStep: sequence.nextStep,
    nextStepAt: sequence.nextStepAt,
    isControl: sequence.isControl,
    recoveryShareBps: sequence.recoveryShareBps,
    autoContact: sequence.autoContact,
    endedReason: sequence.endedReason,
    createdAt: sequence.createdAt,
    updatedAt: sequence.updatedAt,
    sellerUserId: sequence.sellerUserId,
    platformTag: sequence.platformTag,
    cart: {
      id: sequence.cart.id,
      offerId: sequence.cart.offerId,
      customerName: sequence.cart.customerName,
      customerEmail: sequence.cart.customerEmail,
      customerPhone: sequence.cart.customerPhone,
      amountCents: sequence.cart.amountCents,
      step: sequence.cart.step,
      items: sequence.cart.items,
      voucherCode: sequence.cart.voucherCode,
      recoveryCouponCode: sequence.cart.recoveryCouponCode,
      bumpCodes: sequence.cart.bumpCodes,
      contactedAt: sequence.cart.contactedAt,
      recoveredAt: sequence.cart.recoveredAt,
      recoveredTransactionId: sequence.cart.recoveredTransactionId,
      createdAt: sequence.cart.createdAt,
    },
    messages: sequence.messages.map((message) => ({
      id: message.id,
      direction: message.direction,
      step: message.step,
      body: message.body,
      state: message.state,
      attempts: message.attempts,
      error: message.error,
      sentAt: message.sentAt,
      receivedAt: message.receivedAt,
      createdAt: message.createdAt,
    })),
  };
}

@Injectable()
export class CartRecoveryPanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agent: FixedTextSalesAgent,
  ) {}

  private scopeWhere(actor: Actor): Prisma.RecoverySequenceWhereInput {
    return actor.isAdmin ? {} : { sellerUserId: actor.userId };
  }

  async list(actor: Actor, query: ListRecoveryCartsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.RecoverySequenceWhereInput = {
      ...this.scopeWhere(actor),
      ...(query.state ? { state: query.state.toUpperCase() } : {}),
      ...(query.platformTag
        ? { platformTag: query.platformTag.toUpperCase() }
        : {}),
      ...(query.search
        ? {
            cart: {
              OR: [
                {
                  customerName: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
                {
                  customerEmail: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
                {
                  customerPhone: { contains: query.search.replace(/\D/g, '') },
                },
              ],
            },
          }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.recoverySequence.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          cart: true,
          messages: { orderBy: { createdAt: 'asc' } },
        },
      }),
      this.prisma.recoverySequence.count({ where }),
    ]);
    return {
      data: rows.map(serializeSequence),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private async owned(actor: Actor, id: string) {
    const sequence = await this.prisma.recoverySequence.findFirst({
      where: { id, ...this.scopeWhere(actor) },
      include: {
        cart: true,
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!sequence) throw new NotFoundException('Carrinho não encontrado');
    return sequence;
  }

  /** Honest measurement: carts, contacted, replied, recovered, value, share, opt-outs and loss reasons. */
  async report(actor: Actor, query: { from?: string; to?: string }) {
    const range =
      query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {};
    const sequences = await this.prisma.recoverySequence.findMany({
      where: { ...this.scopeWhere(actor), ...range },
      select: {
        id: true,
        state: true,
        isControl: true,
        endedReason: true,
        recoveryShareBps: true,
        cart: {
          select: {
            contactedAt: true,
            recoveredTransactionId: true,
            transactionId: true,
            amountCents: true,
          },
        },
      },
    });
    // The settlement closes the sequence: CONVERTED is a sale paid after an accepted message.
    const recovered = sequences.filter((s) => s.state === 'CONVERTED');
    const recoveredIds = recovered
      .map((s) => s.cart.recoveredTransactionId)
      .filter((id): id is string => Boolean(id));
    const contacted = sequences.filter((s) => s.cart.contactedAt).length;
    const repliedRows = sequences.length
      ? await this.prisma.recoveryMessage.groupBy({
          by: ['sequenceId'],
          where: {
            sequenceId: { in: sequences.map((s) => s.id) },
            direction: 'INBOUND',
          },
        })
      : [];
    const allocations = recoveredIds.length
      ? await this.prisma.recoveryAllocation.aggregate({
          where: { transactionId: { in: recoveredIds } },
          _sum: { amount: true, reversedAmount: true },
        })
      : null;
    const transactions = recoveredIds.length
      ? await this.prisma.transaction.findMany({
          where: { id: { in: recoveredIds } },
          select: { amount: true, netAmount: true },
        })
      : [];
    const reasons: Record<string, number> = {};
    for (const seq of sequences) {
      const key = seq.endedReason ?? (seq.isControl ? 'control' : 'active');
      reasons[key] = (reasons[key] ?? 0) + 1;
    }
    return {
      carts: sequences.length,
      control: sequences.filter((s) => s.isControl).length,
      controlPurchased: sequences.filter(
        (s) => s.isControl && s.cart.recoveredTransactionId,
      ).length,
      contacted,
      replied: repliedRows.length,
      recovered: recovered.length,
      recoveredValue: transactions.reduce(
        (sum, tx) => sum + Number(tx.amount),
        0,
      ),
      recoveredNet: transactions.reduce(
        (sum, tx) => sum + Number(tx.netAmount ?? 0),
        0,
      ),
      recoveryShare: Number(allocations?._sum.amount ?? 0),
      reversedShare: Number(allocations?._sum.reversedAmount ?? 0),
      optOuts: await this.prisma.contactOptOut.count(),
      reasons,
    };
  }

  async detail(actor: Actor, id: string) {
    return serializeSequence(await this.owned(actor, id));
  }

  async takeover(actor: Actor, id: string) {
    const sequence = await this.owned(actor, id);
    await this.prisma.recoverySequence.update({
      where: { id: sequence.id },
      data: {
        state: 'PAUSED',
        endedReason: 'manual_takeover',
        nextStepAt: null,
      },
    });
    return this.detail(actor, id);
  }

  async close(actor: Actor, id: string) {
    const sequence = await this.owned(actor, id);
    await this.prisma.recoverySequence.update({
      where: { id: sequence.id },
      data: {
        state: 'STOPPED',
        endedReason: 'manual_close',
        nextStepAt: null,
      },
    });
    return this.detail(actor, id);
  }

  /** Opens a wa.me link with a ready message; manual contact never earns a recovery share. */
  async contact(actor: Actor, id: string) {
    const sequence = await this.owned(actor, id);
    const cart = sequence.cart;
    if (cart.recoveredTransactionId)
      throw new NotFoundException('Carrinho já convertido');
    const [offer, platform] = await Promise.all([
      cart.offerId
        ? this.prisma.offer.findUnique({
            where: { id: cart.offerId },
            select: { name: true },
          })
        : Promise.resolve(null),
      cart.platformTag
        ? this.prisma.platform.findUnique({
            where: { tag: cart.platformTag },
            select: { name: true },
          })
        : Promise.resolve(null),
    ]);
    const base = (
      process.env.CHECKOUT_BASE_URL ??
      process.env.SIMPAY_CHECKOUT_URL ??
      ''
    ).replace(/\/+$/, '');
    const resumeUrl = cart.resumeToken
      ? `${base}/?retomada=${encodeURIComponent(cart.resumeToken)}${
          cart.recoveryCouponCode
            ? `&cupom=${encodeURIComponent(cart.recoveryCouponCode)}`
            : ''
        }`
      : base;
    const items = Array.isArray(cart.items)
      ? (cart.items as { name?: string; amountCents?: number; kind?: string }[])
      : [];
    const text = await this.agent.reply({
      step: 1,
      cartStep: cart.step,
      customerName: cart.customerName,
      storeName: platform?.name ?? offer?.name ?? '',
      offerName:
        offer?.name ??
        (items.length
          ? items.map((item) => item.name ?? 'Item').join(', ')
          : 'sua compra'),
      amountCents: cart.amountCents,
      items: items.map((item) => ({
        name: item.name ?? 'Item',
        amountCents: item.amountCents ?? 0,
        kind: item.kind,
      })),
      resumeUrl,
      canOfferCoupon: Boolean(cart.recoveryCouponCode),
      couponCode: cart.recoveryCouponCode,
    });
    const phone = canonicalPhone(cart.customerPhone);
    const waUrl = `https://wa.me/55${phone}?text=${encodeURIComponent(text)}`;
    await this.prisma.recoverySequence.update({
      where: { id: sequence.id },
      data: {
        state: 'PAUSED',
        endedReason: 'manual_contact',
        nextStepAt: null,
        recoveryShareBps: null,
      },
    });
    if (!cart.contactedAt)
      await this.prisma.checkoutCart.update({
        where: { id: cart.id },
        data: { contactedAt: new Date() },
      });
    return { waUrl, text };
  }
}
