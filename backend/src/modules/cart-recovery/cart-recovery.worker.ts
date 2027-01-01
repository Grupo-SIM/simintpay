import { Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { Cron, CronExpression, Interval } from '@nestjs/schedule';
import { Prisma, type RecoverySequence } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';
import type { CartRecoverySettingsValues } from './cart-recovery.settings';
import {
  RECOVERY_RETENTION_MS,
  RECOVERY_SEQUENCE_SPACING_MS,
  RECOVERY_STALE_MS,
  brazilOffsetForPhone,
  controlBucket,
  firstStepDelayMinutes,
  isWithinWindow,
  nextStepDelayMinutes,
  nextWindowTime,
  phoneHash,
  phoneVariants,
  sendBudget,
} from './cart-recovery.schedule';
import { FixedTextSalesAgent } from './sales-agent';
import {
  WhatsAppMessenger,
  WhatsAppNotConfiguredError,
} from './whatsapp.messenger';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 20;
const PAGE = 100;

type SequenceRow = RecoverySequence;

@Injectable()
export class RecoveryWorker {
  private running = false;
  private readonly logger = new Logger(RecoveryWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CartRecoverySettingsService,
    private readonly messenger: WhatsAppMessenger,
    private readonly agent: FixedTextSalesAgent,
  ) {}

  @Interval(30_000)
  async run() {
    if (this.running) return;
    this.running = true;
    try {
      await this.createSequences();
      await this.expireStale();
      await this.processDue();
    } catch (error) {
      this.logger.error(
        `Recuperação de carrinho: ${error instanceof Error ? error.message : 'erro'}`,
      );
    } finally {
      this.running = false;
    }
  }

  private checkoutBaseUrl(): string | null {
    const base =
      process.env.CHECKOUT_BASE_URL ?? process.env.SIMPAY_CHECKOUT_URL;
    return base ? base.replace(/\/+$/, '') : null;
  }

  private async systemAdminId(): Promise<string | null> {
    const admin = await this.prisma.user.findFirst({
      where: { role: 'ADMIN', isActive: true, isPurged: false },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return admin?.id ?? null;
  }

  /** Creates one sequence per eligible cart, honouring opt-out, spacing, control group and settings. */
  async createSequences(now = new Date()): Promise<number> {
    let created = 0;
    let after: string | undefined;
    // Ineligible carts stay without a sequence: paging keeps them from hiding the newer ones.
    for (;;) {
      const page = await this.createSequencePage(now, after);
      created += page.created;
      if (!page.last) return created;
      after = page.last;
    }
  }

  private async createSequencePage(now: Date, after?: string) {
    const carts = await this.prisma.checkoutCart.findMany({
      where: {
        deletedAt: null,
        recoveredTransactionId: null,
        sequences: { none: {} },
        createdAt: {
          gte: new Date(now.getTime() - RECOVERY_STALE_MS),
          lte: now,
        },
      },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      select: {
        id: true,
        offerId: true,
        cartId: true,
        platformTag: true,
        sellerUserId: true,
        customerPhone: true,
        customerEmail: true,
        customerName: true,
        step: true,
        amountCents: true,
        items: true,
        resumeToken: true,
        transactionId: true,
        createdAt: true,
      },
    });
    if (!carts.length) return { created: 0, last: null };
    const beneficiaryUserId = await this.systemAdminId();
    if (!beneficiaryUserId) return { created: 0, last: null };
    let created = 0;
    for (const cart of carts) {
      try {
        const resolved = await this.settings.resolveFor({
          sellerUserId: cart.sellerUserId,
          platformTag: cart.platformTag,
        });
        if (!resolved.effective.enabled) continue;
        const settings = resolved.effective;
        if (cart.amountCents < settings.minAmountCents) continue;
        const optOut = await this.prisma.contactOptOut.findUnique({
          where: { phoneHash: phoneHash(cart.customerPhone) },
          select: { id: true },
        });
        if (optOut) continue;
        const variants = phoneVariants(cart.customerPhone);
        const prior = await this.prisma.recoverySequence.findFirst({
          where: {
            sellerUserId: cart.sellerUserId,
            createdAt: {
              gte: new Date(now.getTime() - RECOVERY_SEQUENCE_SPACING_MS),
            },
            cart: { customerPhone: { in: variants } },
            // Expired before any message: the buyer was never contacted.
            NOT: { state: 'EXPIRED', lastOutboundAt: null },
          },
          select: { id: true },
        });
        if (prior) continue;
        const bought = await this.findBought(cart, variants);
        if (bought) continue;
        const isControl =
          settings.controlGroupPercent > 0 &&
          controlBucket(cart.id) < settings.controlGroupPercent;
        const offset = brazilOffsetForPhone(cart.customerPhone);
        const delay = firstStepDelayMinutes(settings, cart.step);
        const due = nextWindowTime(
          new Date(cart.createdAt.getTime() + delay * 60_000),
          offset,
          settings.windowStartHour,
          settings.windowEndHour,
        );
        await this.prisma.recoverySequence.create({
          data: {
            cartId: cart.id,
            sellerUserId: cart.sellerUserId,
            platformTag: cart.platformTag,
            state: isControl
              ? 'CONTROL'
              : settings.autoContact
                ? 'ACTIVE'
                : 'PAUSED',
            nextStep: 1,
            nextStepAt: isControl || !settings.autoContact ? null : due,
            isControl,
            recoveryShareBps: isControl ? null : settings.recoveryShareBps,
            beneficiaryUserId: isControl ? null : beneficiaryUserId,
            autoContact: settings.autoContact,
            endedReason:
              !isControl && !settings.autoContact ? 'auto_contact_off' : null,
          },
        });
        created++;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          continue;
        this.logger.warn(
          `Falha ao criar sequência do carrinho ${cart.id}: ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
      }
    }
    return {
      created,
      last: carts.length === PAGE ? carts[carts.length - 1].id : null,
    };
  }

  /** Drops what should have gone out over a day ago, instead of sending it late. */
  async expireStale(now = new Date()): Promise<number> {
    const { count } = await this.prisma.recoverySequence.updateMany({
      where: {
        state: 'ACTIVE',
        nextStepAt: { lt: new Date(now.getTime() - RECOVERY_STALE_MS) },
      },
      data: { state: 'EXPIRED', endedReason: 'stale', nextStepAt: null },
    });
    return count;
  }

  /** Sends all due messages. A row is leased for 2 minutes; ambiguous sends are never retried. */
  async processDue(now = new Date()): Promise<number> {
    const channel = await this.prisma.cartRecoveryChannel.findUnique({
      where: { id: 'default' },
    });
    if (!channel?.isActive || !this.messenger.isConfigured()) return 0;
    const status = await this.messenger
      .sessionStatus(channel.session)
      .catch(() => null);
    if (status && !/working/i.test(status)) return 0;
    const hourStart = new Date(now.getTime() - 60 * 60 * 1000);
    const dayStart = new Date(now.getTime() - DAY_MS);
    const [hourCount, dayCount] = await Promise.all([
      this.prisma.recoveryMessage.count({
        where: {
          direction: 'OUTBOUND',
          state: { in: ['SENT', 'UNKNOWN'] },
          sentAt: { gte: hourStart },
        },
      }),
      this.prisma.recoveryMessage.count({
        where: {
          direction: 'OUTBOUND',
          state: { in: ['SENT', 'UNKNOWN'] },
          sentAt: { gte: dayStart },
        },
      }),
    ]);
    const budget = sendBudget(hourCount, dayCount, BATCH);
    if (!budget) return 0;

    const due = await this.prisma.$queryRaw<SequenceRow[]>`WITH due AS (
        SELECT id FROM "RecoverySequence"
        WHERE state = 'ACTIVE' AND "nextStepAt" IS NOT NULL AND "nextStepAt" <= NOW()
        ORDER BY "nextStepAt" FOR UPDATE SKIP LOCKED LIMIT ${budget}::int
      ) UPDATE "RecoverySequence" s
        SET "nextStepAt" = NOW() + INTERVAL '2 minutes'
        FROM due WHERE s.id = due.id RETURNING s.*`;
    for (const sequence of due)
      await this.processOne(sequence, channel.session, now);
    return due.length;
  }

  private async findBought(
    cart: {
      offerId: string | null;
      cartId: string | null;
      createdAt: Date;
      customerEmail: string | null;
    },
    variants: string[],
  ) {
    const scope = cart.offerId
      ? { offerId: cart.offerId }
      : cart.cartId
        ? { cartId: cart.cartId }
        : null;
    if (!scope) return null;
    return this.prisma.transaction.findFirst({
      where: {
        ...scope,
        status: 'COMPLETED',
        createdAt: { gte: cart.createdAt },
        OR: [
          { customerPhone: { in: variants } },
          ...(cart.customerEmail
            ? [{ customerEmail: cart.customerEmail }]
            : []),
        ],
      },
      select: { id: true },
    });
  }

  private async ensureRecoveryCoupon(
    cartId: string,
    offer: {
      id: string;
      code: string;
      ownerUserId: string;
      platformTag: string | null;
    },
    percent: number,
    now: Date,
  ): Promise<string | null> {
    const current = await this.prisma.checkoutCart.findUnique({
      where: { id: cartId },
      select: { recoveryCouponCode: true },
    });
    if (current?.recoveryCouponCode) return current.recoveryCouponCode;
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 5; attempt++) {
      const suffix = Array.from(
        { length: 6 },
        () => alphabet[randomInt(alphabet.length)],
      ).join('');
      const code = `VOLTEI${suffix}`;
      try {
        await this.prisma.voucher.create({
          data: {
            userId: offer.ownerUserId,
            code,
            description: 'Recuperação de carrinho',
            discountType: 'PERCENTAGE',
            discountValue: percent,
            maxUsage: 1,
            validFrom: now,
            validUntil: new Date(now.getTime() + 7 * 24 * 60 * 60_000),
            applicablePlans: [offer.id],
            allowedLinkCodes: [offer.code],
            allowedChannels: offer.platformTag ? [offer.platformTag] : [],
            isActive: true,
          },
        });
        await this.prisma.checkoutCart.update({
          where: { id: cartId },
          data: { recoveryCouponCode: code },
        });
        return code;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          continue;
        this.logger.warn(
          `Falha ao criar cupom de recuperação: ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
        return null;
      }
    }
    return null;
  }

  private async stop(sequenceId: string, state: string, reason: string) {
    // A payment settled meanwhile already closed the sequence; keep that result.
    await this.prisma.recoverySequence.updateMany({
      where: { id: sequenceId, state: 'ACTIVE' },
      data: { state, endedReason: reason, nextStepAt: null },
    });
  }

  private async processOne(sequence: SequenceRow, session: string, now: Date) {
    const cart = await this.prisma.checkoutCart.findUnique({
      where: { id: sequence.cartId },
    });
    if (!cart || cart.deletedAt) {
      await this.stop(sequence.id, 'STOPPED', 'cart_deleted');
      return;
    }
    const resolved = await this.settings.resolveFor({
      sellerUserId: cart.sellerUserId,
      platformTag: cart.platformTag,
    });
    if (!resolved.effective.enabled) {
      await this.stop(sequence.id, 'STOPPED', 'disabled');
      return;
    }
    if (!resolved.effective.autoContact) {
      await this.stop(sequence.id, 'PAUSED', 'auto_contact_off');
      return;
    }
    const settings = resolved.effective;
    const optOut = await this.prisma.contactOptOut.findUnique({
      where: { phoneHash: phoneHash(cart.customerPhone) },
      select: { id: true },
    });
    if (optOut) {
      await this.stop(sequence.id, 'STOPPED', 'opt_out');
      return;
    }
    if (cart.recoveredTransactionId) {
      await this.stop(sequence.id, 'STOPPED', 'already_purchased');
      return;
    }
    const variants = phoneVariants(cart.customerPhone);
    const bought = await this.findBought(cart, variants);
    if (bought) {
      await this.stop(sequence.id, 'STOPPED', 'already_purchased');
      return;
    }
    const offset = brazilOffsetForPhone(cart.customerPhone);
    if (
      !isWithinWindow(
        now,
        offset,
        settings.windowStartHour,
        settings.windowEndHour,
      )
    ) {
      await this.prisma.recoverySequence.update({
        where: { id: sequence.id },
        data: {
          nextStepAt: nextWindowTime(
            now,
            offset,
            settings.windowStartHour,
            settings.windowEndHour,
          ),
        },
      });
      return;
    }
    const step = sequence.nextStep;
    if (step > 3) {
      await this.prisma.recoverySequence.update({
        where: { id: sequence.id },
        data: { nextStepAt: null },
      });
      return;
    }
    const base = this.checkoutBaseUrl();
    if (!base || !cart.resumeToken) {
      await this.prisma.recoverySequence.update({
        where: { id: sequence.id },
        data: { nextStepAt: new Date(now.getTime() + 10 * 60_000) },
      });
      return;
    }

    const existing = await this.prisma.recoveryMessage.findFirst({
      where: {
        sequenceId: sequence.id,
        direction: 'OUTBOUND',
        step,
      },
    });
    if (existing && existing.state !== 'FAILED') {
      if (existing.state === 'QUEUED' || existing.state === 'SENDING') {
        await this.prisma.recoveryMessage.update({
          where: { id: existing.id },
          data: { state: 'UNKNOWN', error: 'Interrompido durante o envio' },
        });
        await this.stop(sequence.id, 'PAUSED', 'unknown_delivery');
      } else {
        await this.advance(sequence, step, settings, offset, now);
      }
      return;
    }
    if (existing && existing.attempts >= 2) {
      await this.stop(sequence.id, 'STOPPED', 'send_failed');
      return;
    }

    const [offer, platform] = await Promise.all([
      cart.offerId
        ? this.prisma.offer.findUnique({
            where: { id: cart.offerId },
            select: {
              id: true,
              name: true,
              code: true,
              ownerUserId: true,
              platformTag: true,
            },
          })
        : Promise.resolve(null),
      cart.platformTag
        ? this.prisma.platform.findUnique({
            where: { tag: cart.platformTag },
            select: { name: true },
          })
        : Promise.resolve(null),
    ]);
    const items = Array.isArray(cart.items)
      ? (cart.items as { name?: string; amountCents?: number; kind?: string }[])
      : [];
    const couponAllowed =
      Boolean(cart.offerId) &&
      Boolean(settings.couponEnabled) &&
      settings.maxDiscountPercent > 0;
    let couponCode: string | null = null;
    if (couponAllowed && offer) {
      if (cart.recoveryCouponCode) couponCode = cart.recoveryCouponCode;
      else if (step === 3)
        couponCode = await this.ensureRecoveryCoupon(
          cart.id,
          offer,
          settings.maxDiscountPercent,
          now,
        );
    }
    const resumeUrl = `${base}/?retomada=${encodeURIComponent(cart.resumeToken)}${
      couponCode ? `&cupom=${encodeURIComponent(couponCode)}` : ''
    }`;
    const text = await this.agent.reply({
      step,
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
      canOfferCoupon: couponAllowed,
      couponCode,
    });

    const message = existing
      ? await this.prisma.recoveryMessage.update({
          where: { id: existing.id },
          data: {
            body: text,
            state: 'SENDING',
            attempts: { increment: 1 },
            error: null,
          },
        })
      : await this.prisma.recoveryMessage.create({
          data: {
            sequenceId: sequence.id,
            direction: 'OUTBOUND',
            step,
            body: text,
            state: 'SENDING',
            attempts: 1,
          },
        });

    try {
      await this.messenger.sendText(cart.customerPhone, text, session);
    } catch (error) {
      await this.handleSendError(sequence, message.id, error, now);
      return;
    }
    await this.prisma.recoveryMessage.update({
      where: { id: message.id },
      data: { state: 'SENT', sentAt: now, error: null },
    });
    if (!cart.contactedAt)
      await this.prisma.checkoutCart.update({
        where: { id: cart.id },
        data: { contactedAt: now },
      });
    await this.advance(sequence, step, settings, offset, now);
  }

  private async advance(
    sequence: SequenceRow,
    step: number,
    settings: CartRecoverySettingsValues,
    offset: number,
    now: Date,
  ) {
    const delay = nextStepDelayMinutes(settings, step);
    const nextStep = step + 1;
    await this.prisma.recoverySequence.updateMany({
      where: { id: sequence.id, state: 'ACTIVE' },
      data: {
        nextStep,
        lastOutboundAt: now,
        nextStepAt:
          delay > 0 && nextStep <= 3
            ? nextWindowTime(
                new Date(now.getTime() + delay * 60_000),
                offset,
                settings.windowStartHour,
                settings.windowEndHour,
              )
            : null,
      },
    });
  }

  private async handleSendError(
    sequence: SequenceRow,
    messageId: string,
    error: unknown,
    now: Date,
  ) {
    const err = error as {
      status?: number;
      name?: string;
      message?: string;
    };
    const name = err?.name ?? '';
    const message = err?.message ?? '';
    const status = typeof err?.status === 'number' ? err.status : undefined;
    const isInvalid =
      name === 'InvalidWhatsAppPhoneError' || status === 400 || status === 404;
    if (isInvalid) {
      await this.prisma.recoveryMessage.update({
        where: { id: messageId },
        data: { state: 'FAILED', error: message || 'Telefone inválido' },
      });
      await this.stop(sequence.id, 'STOPPED', 'invalid_phone');
      return;
    }
    if (error instanceof WhatsAppNotConfiguredError) {
      await this.prisma.recoveryMessage.update({
        where: { id: messageId },
        data: { state: 'FAILED', error: message },
      });
      await this.prisma.recoverySequence.update({
        where: { id: sequence.id },
        data: { nextStepAt: new Date(now.getTime() + 10 * 60_000) },
      });
      return;
    }
    const ambiguous =
      status === 0 ||
      name === 'AbortError' ||
      name === 'TimeoutError' ||
      /timeout|timed out|abort|network|fetch failed/i.test(message);
    if (ambiguous) {
      await this.prisma.recoveryMessage.update({
        where: { id: messageId },
        data: {
          state: 'UNKNOWN',
          error: message || 'Envio sem confirmação',
          sentAt: now,
        },
      });
      await this.stop(sequence.id, 'PAUSED', 'unknown_delivery');
      return;
    }
    await this.prisma.recoveryMessage.update({
      where: { id: messageId },
      data: { state: 'FAILED', error: message || 'Falha ao enviar' },
    });
    if (status === 429) {
      await this.prisma.recoverySequence.update({
        where: { id: sequence.id },
        data: { nextStepAt: new Date(now.getTime() + 15 * 60_000) },
      });
      return;
    }
    const attempts = await this.prisma.recoveryMessage.findUnique({
      where: { id: messageId },
      select: { attempts: true },
    });
    if ((attempts?.attempts ?? 2) >= 2) {
      await this.stop(sequence.id, 'STOPPED', 'send_failed');
      return;
    }
    await this.prisma.recoverySequence.update({
      where: { id: sequence.id },
      data: { nextStepAt: new Date(now.getTime() + 10 * 60_000) },
    });
  }

  /** Stops every active sequence of a buyer (opt-out or manual close). */
  async stopSequencesForPhone(phone: string, reason: string) {
    const sequences = await this.prisma.recoverySequence.findMany({
      where: {
        state: { in: ['WAITING', 'ACTIVE', 'PAUSED'] },
        cart: { customerPhone: { in: phoneVariants(phone) } },
      },
      select: { id: true },
    });
    if (!sequences.length) return 0;
    await this.prisma.recoverySequence.updateMany({
      where: { id: { in: sequences.map((s) => s.id) } },
      data: {
        state: 'STOPPED',
        endedReason: reason,
        nextStepAt: null,
      },
    });
    return sequences.length;
  }
  /** Retention: carts and messages expire after 90 days; opt-outs and financial rows stay. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOldCarts(now = new Date()) {
    await this.prisma.checkoutCart.deleteMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - RECOVERY_RETENTION_MS) },
      },
    });
  }
}
