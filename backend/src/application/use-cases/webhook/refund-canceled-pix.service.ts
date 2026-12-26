import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ApiDomClient } from '../../../infrastructure/http/api-dom.client';
import { decryptPlatformSecret } from '../../../modules/platform-integrations/platform-secrets';

/** The DOM PIX lives 24h; the margin covers a late payment notification. */
const WATCH_WINDOW_MS = 48 * 3_600_000;
const PAID = new Set(['paid', 'approved', 'completed']);

/**
 * DOM cannot cancel a pending PIX, so a cancelled one stays payable. This refunds it when that happens. It polls DOM
 * instead of hooking the settlement paths: a cancelled transaction is FAILED, so none of them credits the wallet.
 */
@Injectable()
export class RefundCanceledPixService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RefundCanceledPixService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: ApiDomClient,
  ) {}

  onApplicationBootstrap(): void {
    this.timer ??= setInterval(() => void this.sweep(), 30_000);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async sweep(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const canceled = await this.prisma.transaction.findMany({
        where: {
          canceledAt: { gte: new Date(Date.now() - WATCH_WINDOW_MS) },
          cancelRefundAt: null,
          domPaymentId: { not: null },
        },
        select: { id: true, domPaymentId: true },
        // Least recently checked first, so a large backlog cannot starve any row.
        orderBy: { updatedAt: 'asc' },
        take: 100,
      });
      if (!canceled.length) return;
      const token = await this.token();
      for (const row of canceled) await this.check(token, row);
    } catch (error) {
      this.logger.error(
        `[CanceledPix] sweep failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async check(
    token: string,
    row: { id: string; domPaymentId: string | null },
  ) {
    const paymentId = row.domPaymentId!;
    try {
      // ApiDomClient normalizes the detail as `{ order: { type } }`, where `type` is the DOM status.
      const remote = (await this.gateway.getDomTransactionDetail(
        token,
        paymentId,
      )) as { order?: { type?: string } };
      const status = String(remote.order?.type ?? '').toLowerCase();
      if (!PAID.has(status)) {
        await this.prisma.transaction.update({
          where: { id: row.id },
          data: { updatedAt: new Date() },
        });
        return;
      }
      // Claimed before the call: DOM takes no idempotency key, so two instances must not both refund.
      const claimed = await this.prisma.transaction.updateMany({
        where: { id: row.id, cancelRefundAt: null },
        data: { cancelRefundAt: new Date() },
      });
      if (!claimed.count) return;
      try {
        await this.gateway.refundTransaction(token, paymentId, {
          message: 'PIX cancelado antes do pagamento',
        });
        this.logger.warn(
          `[CanceledPix] refunded: tx=${row.id} domPaymentId=${paymentId}`,
        );
      } catch (error) {
        await this.prisma.transaction.update({
          where: { id: row.id },
          data: { cancelRefundAt: null },
        });
        throw error;
      }
    } catch (error) {
      this.logger.error(
        `[CanceledPix] tx=${row.id} domPaymentId=${paymentId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async token(): Promise<string> {
    const profile = await this.prisma.paymentIntegrationProfile.findUnique({
      where: { code: 'DELIVERY' },
    });
    if (!profile) throw new Error('DELIVERY_PROFILE_NOT_CONFIGURED');
    return decryptPlatformSecret(profile.encryptedCredential);
  }
}
