import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { decryptPlatformSecret } from '../platform-integrations/platform-secrets';
import { getPlatformIntegrationValue } from '../platform-integrations/platform-integrations.store';

/** Durable queues drained by this worker; both share the same lease/backoff columns. */
export const RECEIPT_QUEUE = 'EbookSettlementReceipt';
export const NOTIFICATION_QUEUE = 'EbookPaymentNotification';
type Queue = typeof RECEIPT_QUEUE | typeof NOTIFICATION_QUEUE;

const BASE_BACKOFF_MS = 15_000;
const MAX_BACKOFF_MS = 30 * 60_000;
const LEASE_MS = 60_000;
const BATCH = 10;
export const REQUEST_TIMEOUT_MS = 5_000;

export function outboxMaxAttempts(): number {
  const configured = Number(process.env.EBOOK_OUTBOX_MAX_ATTEMPTS);
  return Number.isInteger(configured) && configured > 0 ? configured : 15;
}

/** Delay before the next try after `attempts` failed ones: 15s, 30s, 1m ... capped at 30 minutes. */
export function outboxBackoffMs(attempts: number): number {
  return Math.min(
    BASE_BACKOFF_MS * 2 ** Math.max(attempts - 1, 0),
    MAX_BACKOFF_MS,
  );
}

type Claimed = { id: string; payload: unknown; attempts: number };
type Outcome = { ok: true } | { ok: false; error: string };

/**
 * Queues the legacy payment-confirmation notice for retry (the immediate attempt already failed once).
 * Idempotent per `id`: a redelivered DOM webhook never queues a second notice for the same payment.
 */
export async function enqueueEbookPaymentNotification(
  prisma: Pick<PrismaService, '$executeRaw'>,
  id: string,
  payload: Record<string, unknown>,
  firstError: string,
): Promise<void> {
  await prisma.$executeRaw`INSERT INTO "EbookPaymentNotification" (id, payload, attempts, "nextAttemptAt", "lastError")
    VALUES (${id}, ${JSON.stringify(payload)}::jsonb, 1, now() + (${outboxBackoffMs(1)}::double precision * interval '1 millisecond'), ${firstError.slice(0, 500)})
    ON CONFLICT (id) DO NOTHING`;
}

@Injectable()
export class EbookReceiptOutboxService {
  private readonly logger = new Logger(EbookReceiptOutboxService.name);
  private running = false;
  constructor(private readonly prisma: PrismaService) {}

  @Interval(15000)
  async deliver() {
    if (this.running) return;
    this.running = true;
    try {
      await this.deliverReceipts();
      await this.deliverNotifications();
    } finally {
      this.running = false;
    }
  }

  async deliverReceipts() {
    const platform = await this.prisma.platform.findUnique({
      where: { tag: 'EBOOK' },
      include: { integrations: true },
    });
    if (!platform?.isActive) return;
    const backend = platform.integrations.find(
      (row) => row.key === 'BACKEND_URL',
    )?.url;
    const credential = platform.integrations.find(
      (row) => row.key === 'INTERNAL_TOKEN',
    );
    if (!backend || !credential?.encryptedValue) return;
    const token = decryptPlatformSecret(credential.encryptedValue);
    if (!token) return;
    const endpoint = `${backend.replace(/\/+$/, '')}/internal/ebook/settlements/receipts`;
    await this.drain(RECEIPT_QUEUE, endpoint, token);
  }

  async deliverNotifications() {
    const platform = await this.prisma.platform.findUnique({
      where: { tag: 'EBOOK' },
      include: { integrations: true },
    });
    const backend =
      platform?.integrations.find((row) => row.key === 'BACKEND_URL')?.url ??
      getPlatformIntegrationValue('EBOOK', 'BACKEND_URL');
    const token =
      process.env.API_MACHINE_INTERNAL_TOKEN ||
      process.env.INTERNAL_SERVICE_TOKEN ||
      '';
    if (!backend?.trim() || !token) return;
    const endpoint = `${backend.trim().replace(/\/+$/, '')}/webhook/payment-confirmation`;
    await this.drain(NOTIFICATION_QUEUE, endpoint, token);
  }

  /**
   * Leases a batch of due rows (SKIP LOCKED, no transaction held during HTTP), posts them concurrently and records
   * each outcome on its own row. A crash after the POST only lets the lease expire, so delivery is at-least-once.
   */
  private async drain(queue: Queue, endpoint: string, token: string) {
    const rows = await this.claim(queue);
    await Promise.all(
      rows.map(async (row) => {
        const outcome = await this.post(endpoint, token, row.payload);
        await this.record(queue, row, outcome);
      }),
    );
  }

  private async claim(queue: Queue): Promise<Claimed[]> {
    const table = Prisma.raw(`"${queue}"`);
    // A settlement's receipts go out in revision order: an earlier undelivered, non-failed one holds back
    // only the later receipts of the same settlement, never other settlements.
    const ordered =
      queue === RECEIPT_QUEUE
        ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM "EbookSettlementReceipt" earlier
            WHERE earlier."settlementId" = r."settlementId" AND earlier."deliveredAt" IS NULL AND earlier."failedAt" IS NULL
            AND (earlier."createdAt", earlier.id) < (r."createdAt", r.id))`
        : Prisma.empty;
    return this.prisma.$queryRaw<Claimed[]>`
      UPDATE ${table} SET attempts = attempts + 1, "lockedUntil" = now() + (${LEASE_MS}::double precision * interval '1 millisecond')
      WHERE id IN (
        SELECT r.id FROM ${table} r
        WHERE r."deliveredAt" IS NULL AND r."failedAt" IS NULL AND r."nextAttemptAt" <= now()
          AND (r."lockedUntil" IS NULL OR r."lockedUntil" < now()) ${ordered}
        ORDER BY r."nextAttemptAt", r."createdAt", r.id
        FOR UPDATE SKIP LOCKED LIMIT ${BATCH}::int)
      RETURNING id, payload, attempts`;
  }

  private async post(
    endpoint: string,
    token: string,
    payload: unknown,
  ): Promise<Outcome> {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-token': token,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) return { ok: true };
      return { ok: false, error: `HTTP ${response.status}` };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async record(queue: Queue, row: Claimed, outcome: Outcome) {
    const table = Prisma.raw(`"${queue}"`);
    if (outcome.ok) {
      await this.prisma
        .$executeRaw`UPDATE ${table} SET "deliveredAt" = now(), "lockedUntil" = NULL, "lastError" = NULL WHERE id = ${row.id}`;
      return;
    }
    const error = outcome.error.slice(0, 500);
    if (row.attempts >= outboxMaxAttempts()) {
      this.logger.error(
        `[${queue}] ${row.id} abandoned after ${row.attempts} attempts: ${error}`,
      );
      await this.prisma
        .$executeRaw`UPDATE ${table} SET "failedAt" = now(), "lockedUntil" = NULL, "lastError" = ${error} WHERE id = ${row.id}`;
      return;
    }
    await this.prisma
      .$executeRaw`UPDATE ${table} SET "nextAttemptAt" = now() + (${outboxBackoffMs(row.attempts)}::double precision * interval '1 millisecond'), "lockedUntil" = NULL, "lastError" = ${error} WHERE id = ${row.id}`;
  }
}
