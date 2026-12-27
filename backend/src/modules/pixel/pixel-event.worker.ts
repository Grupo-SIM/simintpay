import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression, Interval } from '@nestjs/schedule';
import type { PixelEventOutbox } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { decryptPlatformSecret } from '../platform-integrations/platform-secrets';
import { nextAttemptAt } from './checkout-tracking';
import { PlatformSalesEventsService } from '../platform-core/platform-sales-events.service';
import { CheckoutTrackingService } from './checkout-tracking.service';
import { sendCapiEvent } from './meta-capi';

const CONCURRENCY = 10;
const DAY = 24 * 60 * 60_000;

/** Drains the Conversions API queue. Each pixel is its own row, so one failing never holds another. */
@Injectable()
export class PixelEventWorker implements OnModuleInit {
  private running = false;
  private readonly logger = new Logger(PixelEventWorker.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly tracking: CheckoutTrackingService,
    private readonly sales: PlatformSalesEventsService,
  ) {}

  onModuleInit() {
    this.sales.beforeCapture = () => this.tracking.capture();
  }

  @Interval(10_000)
  async run() {
    if (this.running) return;
    this.running = true;
    try {
      // A capture problem must not stop what is already queued.
      await this.tracking.capture().catch((e: unknown) => this.report(e));
      while ((await this.deliverBatch()) === 50);
    } catch (error) {
      this.report(error);
    } finally {
      this.running = false;
    }
  }

  private report(error: unknown) {
    this.logger.error(
      `Fila de eventos do checkout: ${error instanceof Error ? error.message : 'erro'}`,
    );
  }

  /** Leases up to 50 due rows (2 min, safe with several instances) and sends them. */
  async deliverBatch(retryAfterMs?: number): Promise<number> {
    const rows = await this.prisma.$queryRaw<PixelEventOutbox[]>`WITH due AS (
        SELECT id FROM "PixelEventOutbox" WHERE status = 'pending' AND "nextAttemptAt" <= NOW()
        ORDER BY "nextAttemptAt" FOR UPDATE SKIP LOCKED LIMIT 50
      ) UPDATE "PixelEventOutbox" e SET "nextAttemptAt" = NOW() + INTERVAL '2 minutes' FROM due WHERE e.id = due.id RETURNING e.*`;
    if (!rows.length) return 0;
    const [configs, platforms] = await Promise.all([
      this.prisma.pixelConfig.findMany({
        where: { scopeKey: { in: [...new Set(rows.map((r) => r.scopeKey))] } },
      }),
      this.prisma.platform.findMany({
        where: {
          id: {
            in: [...new Set(rows.flatMap((r) => r.platformId ?? []))],
          },
        },
        select: { id: true, isActive: true },
      }),
    ]);
    const byKey = new Map(configs.map((c) => [c.scopeKey, c]));
    const active = new Set(
      platforms.filter((p) => p.isActive).map((p) => p.id),
    );
    for (let i = 0; i < rows.length; i += CONCURRENCY)
      await Promise.all(
        rows.slice(i, i + CONCURRENCY).map((row) => {
          const config = byKey.get(row.scopeKey);
          return this.deliver(
            row,
            // Pixel removed or replaced: the event dies here, it never falls to a less specific level.
            (!row.platformId || active.has(row.platformId)) &&
              config?.pixelId === row.pixelId
              ? config.tokenCipher
              : null,
            retryAfterMs,
          );
        }),
      );
    return rows.length;
  }

  private async deliver(
    row: PixelEventOutbox,
    tokenCipher: string | null,
    retryAfterMs?: number,
  ) {
    if (!tokenCipher || !row.payload) {
      await this.prisma.pixelEventOutbox.update({
        where: { id: row.id },
        data: {
          status: 'cancelled',
          lastError: 'Pixel removido ou plataforma inativa',
        },
      });
      return;
    }
    let result: Awaited<ReturnType<typeof sendCapiEvent>>;
    try {
      result = await sendCapiEvent(
        row.pixelId,
        decryptPlatformSecret(tokenCipher),
        row.payload,
        retryAfterMs,
      );
    } catch {
      result = { ok: false, error: 'Token do pixel ilegível' };
    }
    const attempts = row.attempts + 1;
    const now = new Date();
    if (result.ok) {
      await this.prisma.pixelEventOutbox.update({
        where: { id: row.id },
        data: {
          status: 'delivered',
          attempts,
          deliveredAt: now,
          lastError: null,
        },
      });
      return;
    }
    const next = nextAttemptAt(row.eventAt, attempts, now);
    await this.prisma.pixelEventOutbox.update({
      where: { id: row.id },
      data: {
        attempts,
        lastError: result.error,
        ...(next ? { nextAttemptAt: next } : { status: 'failed' }),
      },
    });
  }

  /** Personal data expires: event bodies after 14 days, buyer IP and user agent after 90. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purge(now = Date.now()) {
    await this.prisma
      .$executeRaw`UPDATE "PixelEventOutbox" SET payload = NULL WHERE payload IS NOT NULL AND "createdAt" < ${new Date(now - 14 * DAY)}`;
    await this.prisma.checkoutTrackingContext.deleteMany({
      where: { createdAt: { lt: new Date(now - 90 * DAY) } },
    });
    // Retenção de 90 dias para IP e navegador guardados no contrato durante o teste grátis.
    await this.prisma
      .$executeRaw`UPDATE "BillingContract" SET metadata = jsonb_set(jsonb_set(metadata, '{trialTracking,clientIp}', 'null'::jsonb), '{trialTracking,clientUserAgent}', 'null'::jsonb)
        WHERE metadata ? 'trialTracking'
          AND (metadata->'trialTracking'->>'clientIp' IS NOT NULL OR metadata->'trialTracking'->>'clientUserAgent' IS NOT NULL)
          AND (metadata->'trialTracking'->>'recordedAt')::timestamptz < ${new Date(now - 90 * DAY)}`;
  }
}
