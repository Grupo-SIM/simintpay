import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { OfferFulfillmentService } from './offer-fulfillment.service';

const LIMIT = 200;
const SWEEP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Looks for recurring-offer contracts whose access ended (cancelled and past `accessEndsAt`,
 * suspended, or finished) and queues `subscription_expired` on the signed outbox (platform `WEBHOOK_URL`) and sends the legacy body to the offer's own URL, once per paid cycle. Retries on the next
 * run when the receiver is down: the marker on the last paid Charge is released on failure.
 */
@Injectable()
export class OfferLegacyWebhookCron {
  private readonly logger = new Logger(OfferLegacyWebhookCron.name);
  private running = false;
  private sweeping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly fulfillment: OfferFulfillmentService,
  ) {}

  @Interval(5 * 60 * 1000)
  async run(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const rows = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT c."id" FROM "BillingContract" c
        JOIN "Offer" o ON o."id" = c."offerId"
        WHERE o."renewalMode" <> 'NONE'
          AND (
            o."metadata"->>'webhookUrl' IS NOT NULL
            OR o."platformTag" IN (
              SELECT p."tag" FROM "Platform" p
              JOIN "PlatformIntegration" i ON i."platformId" = p."id"
              WHERE i."key" = 'WEBHOOK_URL' AND i."url" IS NOT NULL
            )
          )
          AND (
            (c."status" = 'CANCELLED' AND (c."accessEndsAt" IS NULL OR c."accessEndsAt" <= ${now}))
            OR c."status" = 'SUSPENDED'
            OR (c."status" = 'INACTIVE' AND c."currentPeriodEnd" <= ${now})
          )
          AND EXISTS (
            SELECT 1 FROM "Charge" ch
            WHERE ch."id" = (
              SELECT l."id" FROM "Charge" l
              WHERE l."contractId" = c."id" AND l."status" = 'PAID'
              ORDER BY l."paidAt" DESC NULLS LAST, l."createdAt" DESC, l."id" DESC LIMIT 1
            ) AND (
              ch."snapshot" #> ARRAY['fulfillment', 'subscriptionExpired']::text[] IS NULL
              OR ch."snapshot" #> ARRAY['fulfillment', 'webhookExpired']::text[] IS NULL
            )
          )
        LIMIT ${LIMIT}`;
      for (const row of rows) {
        try {
          await this.fulfillment.notifyContractExpired(row.id);
        } catch (err: unknown) {
          this.logger.error(
            `Falha ao avisar a expiração do contrato ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      return rows.length;
    } catch (err: unknown) {
      this.logger.error(
        `Falha na varredura de assinaturas expiradas: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }

  /**
   * Durable retry of the sale/renewal callbacks. The in-process timers of
   * `OfferFulfillmentService` are lost on a restart (or give up after ~6 minutes); the step
   * markers on the Charge are the persisted state, so a paid (or refunded) Charge of the last
   * seven days with a missing marker is delivered again. Delivery is idempotent by marker.
   */
  @Interval(60 * 1000)
  async sweepSettled(now = new Date()): Promise<number> {
    if (this.sweeping) return 0;
    this.sweeping = true;
    try {
      const settledBefore = new Date(now.getTime() - 2 * 60 * 1000);
      const since = new Date(now.getTime() - SWEEP_WINDOW_MS);
      const paid = await this.prisma.$queryRaw<{ transactionId: string }[]>`
        SELECT ch."transactionId" FROM "Charge" ch
        JOIN "Offer" o ON o."id" = ch."offerId"
        WHERE ch."status" = 'PAID' AND ch."transactionId" IS NOT NULL
          AND ch."paidAt" >= ${since} AND ch."paidAt" <= ${settledBefore}
          AND (
            CASE WHEN o."renewalMode" = 'NONE'
              THEN ch."snapshot" #> ARRAY['fulfillment', 'webhookApproved']::text[] IS NULL
              ELSE ch."snapshot" #> ARRAY['fulfillment', 'webhookActivated']::text[] IS NULL
                AND ch."snapshot" #> ARRAY['fulfillment', 'webhookRenewed']::text[] IS NULL
            END
          )
        UNION ALL
        SELECT ch."transactionId" FROM "Charge" ch
        WHERE ch."cartId" IS NOT NULL AND ch."status" = 'PAID' AND ch."transactionId" IS NOT NULL
          AND ch."paidAt" >= ${since} AND ch."paidAt" <= ${settledBefore}
          AND ch."customerEmail" IS NOT NULL
          AND ch."snapshot" #> ARRAY['fulfillment', 'email']::text[] IS NULL
        LIMIT ${LIMIT}`;
      const refunded = await this.prisma.$queryRaw<{ transactionId: string }[]>`
        SELECT ch."transactionId" FROM "Charge" ch
        JOIN "Offer" o ON o."id" = ch."offerId"
        JOIN "Transaction" t ON t."id" = ch."transactionId"
        WHERE o."renewalMode" = 'NONE' AND t."status" IN ('REFUNDED', 'CHARGEBACK')
          AND t."updatedAt" >= ${since} AND t."updatedAt" <= ${settledBefore}
          AND ch."snapshot" #> ARRAY['fulfillment', 'webhookApproved']::text[] IS NOT NULL
          AND ch."snapshot" #> ARRAY[
            'fulfillment',
            CASE WHEN t."status" = 'CHARGEBACK' THEN 'webhookChargeback' ELSE 'webhookRefunded' END
          ]::text[] IS NULL
        ORDER BY t."updatedAt" LIMIT ${LIMIT}`;
      const todo = [
        ...paid.map((r) => ({
          transactionId: r.transactionId,
          kind: 'PAID' as const,
        })),
        ...refunded.map((r) => ({
          transactionId: r.transactionId,
          kind: 'REFUNDED' as const,
        })),
      ];
      for (const event of todo) {
        try {
          await this.fulfillment.deliver(event);
        } catch (err: unknown) {
          this.logger.error(
            `Falha ao reenviar o webhook da tx ${event.transactionId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      return todo.length;
    } catch (err: unknown) {
      this.logger.error(
        `Falha na varredura de webhooks pendentes: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    } finally {
      this.sweeping = false;
    }
  }
}
