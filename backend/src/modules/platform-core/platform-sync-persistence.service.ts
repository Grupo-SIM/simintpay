import {
  bindLinkPayment,
  linkChargeReference,
  settleFinalNet,
} from './link-settlement';
import { markChargeSettled } from '../billing-core/charge-settlement';
import { PlatformHistoricalSync } from './platform-historical-sync';
import {
  canSyncTransition,
  acceptsPlatformSyncDescription,
  platformSyncAdapter,
  syncStatus,
} from './platform-sync.adapter';
import {
  canonicalTransactionPlatformTag,
  transactionPlatformTag,
  transactionPlatformTagData,
} from './transaction-platform';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { estimateDomFeeReais } from '../../application/helpers/dom-fee-estimate.helper';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  PAYMENT_GATEWAY,
  type IPaymentGateway,
} from '../../core/services/payment-gateway.interface';
import { getPlatformIntegrationValue } from '../platform-integrations/platform-integrations.store';
import { PlatformEventsService } from './platform-events.service';
import { applyWalletEntry } from '../wallet-ledger/wallet-ledger';

/** Corporate adapters select and normalize; writes, wallet deltas and dedup are shared. */
@Injectable()
export class PlatformSyncPersistenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: PlatformEventsService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: IPaymentGateway,
  ) {}

  private readonly running = new Map<
    string,
    { mode: string; task: Promise<unknown> }
  >();

  private run(
    tag: string,
    mode: string,
    execute: () => Promise<unknown>,
  ): Promise<unknown> {
    const active = this.running.get(tag);
    if (active)
      return active.mode === mode
        ? active.task
        : active.task
            .catch(() => undefined)
            .then(() => this.run(tag, mode, execute));
    const task = execute().finally(() => {
      if (this.running.get(tag)?.task === task) this.running.delete(tag);
    });
    this.running.set(tag, { mode, task });
    return task;
  }
  poll(tag: string) {
    return this.run(tag, 'poll', () => this.executePoll(tag));
  }
  history(
    tag: string,
    context?: import('./platform-context.service').PlatformContext,
  ) {
    return this.run(tag, 'history', () =>
      new PlatformHistoricalSync(
        this.prisma,
        this.gateway,
        this.persist.bind(this),
      ).run(tag, context),
    );
  }

  private async executePoll(tag: string) {
    const platform = await this.prisma.platform.findUnique({
      where: { tag },
      include: { owner: true },
    });
    if (
      !platform?.isActive ||
      !platform.owner.isActive ||
      platform.owner.isPurged ||
      platform.acquirer !== 'DOM'
    )
      return;
    const adapter = platformSyncAdapter(tag);
    if (!adapter) return;
    if (!adapter.directSync) return;
    if (getPlatformIntegrationValue(tag, 'ENABLE_DOM_SYNC') !== 'true') return;
    const token = process.env.DOM_TOKEN;
    if (!token) return;
    let changed = 0;
    for (let page = 1; page <= 3; page++) {
      const rows: any[] =
        (
          await this.gateway.listDomTransactions(token, {
            page,
            limit: 100,
            begin_date: new Date(Date.now() - 90 * 86400000)
              .toISOString()
              .slice(0, 10),
            end_date: new Date().toISOString().slice(0, 10),
          })
        ).transactions ?? [];
      for (const row of rows) {
        const description = String(row.product_first ?? row.description ?? '');
        if (!acceptsPlatformSyncDescription(description, tag)) continue;
        if (await this.persist(platform, row, description)) changed++;
      }
      if (rows.length < 100) break;
    }
    return { updated: changed };
  }

  private async persist(
    platform: { id: string; tag: string; ownerUserId: string },
    row: any,
    description: string,
  ) {
    const paymentId = String(row.order_id ?? row.paymentId ?? row.id ?? '');
    const transactionId = row.id == null ? null : String(row.id);
    if (!paymentId) return false;
    let amount: Prisma.Decimal,
      netAmount: Prisma.Decimal,
      totalFee: Prisma.Decimal,
      domFee: Prisma.Decimal;
    try {
      amount = new Prisma.Decimal(row.amount ?? 0);
      netAmount = new Prisma.Decimal(
        row.liquid_amount ?? row.amountWithoutAllFee ?? amount.mul('0.91'),
      );
      totalFee = new Prisma.Decimal(row.fee_total ?? row.fee ?? 0);
      domFee = new Prisma.Decimal(row.dom_fee ?? 0);
      // A DOM reporta só o MDR percentual; o custo real inclui o fixo da tabela de taxas.
      const scheduled = new Prisma.Decimal(
        estimateDomFeeReais({
          amountReais: Number(amount),
          paymentMethod: row.payment_method,
          installments: Number(row.installments ?? 1),
          tenantTag: platform.tag,
          cardBrand: row.card_brand,
        }),
      ).toDecimalPlaces(2);
      if (scheduled.gt(domFee)) domFee = scheduled;
    } catch {
      return false;
    }
    if (
      !totalFee.isFinite() ||
      !domFee.isFinite() ||
      totalFee.lt(0) ||
      domFee.lt(0)
    )
      return false;
    if (
      !amount.isFinite() ||
      !netAmount.isFinite() ||
      amount.lt(0) ||
      netAmount.lt(0)
    )
      return false;
    const status = syncStatus(row.status);
    if (!status) return false;
    const createdAt =
      row.created_at == null ? undefined : new Date(row.created_at);
    if (createdAt && !Number.isFinite(createdAt.getTime())) return false;
    const marker = `[TENANT:${platform.tag}]`;
    const data = {
      amount,
      netAmount,
      totalFee,
      acquirerFee: domFee,
      platformFee: Prisma.Decimal.max(0, totalFee.minus(domFee)),
      status,
      description: description.includes(marker)
        ? description
        : `${description} ${marker}`,
      customerName: row.customer_name ?? row.name,
      customerEmail: row.customer_email ?? row.email,
      customerDocument: row.customer_document ?? row.document,
      customerPhone: row.customer_phone ?? row.mobile_phone,
    };
    let stored: unknown;
    try {
      stored = await this.prisma.$transaction(async (tx) => {
        const active = await tx.platform.findUnique({
          where: { id: platform.id },
          include: { owner: true },
        });
        if (
          !active?.isActive ||
          !active.owner.isActive ||
          active.owner.isPurged ||
          active.ownerUserId !== platform.ownerUserId
        )
          return null;
        const reference = linkChargeReference(description);
        const existing = await tx.transaction.findFirst({
          where: {
            OR: [
              { domPaymentId: paymentId },
              ...(reference
                ? [{ id: reference, settlementBasis: 'FINAL_NET' }]
                : []),
              ...(transactionId ? [{ domTransactionId: transactionId }] : []),
            ],
          },
        });
        if (
          existing &&
          (transactionPlatformTag(existing) !==
            canonicalTransactionPlatformTag(platform.tag) ||
            existing.acquirer !== 'DOM')
        )
          return null;
        if (existing?.settlementBasis === 'FINAL_NET') {
          await bindLinkPayment(tx, existing, paymentId);
          const changed = await settleFinalNet(tx, existing, status, 'POLLING');
          if (changed) await markChargeSettled(tx, existing.id, status);
          return changed ? { ...existing, status } : null;
        }
        // Historical transaction always belongs to original wallet, even after ownership transfer.
        const userId = existing?.userId ?? platform.ownerUserId;
        const canonical = /^[a-f0-9]{64}$/.test(existing?.id ?? '');
        const grossWallet =
          platformSyncAdapter(platform.tag)?.grossWallet === true && !canonical;
        if (existing?.canceledAt) return null;
        if (existing && !canSyncTransition(existing.status, status))
          return null;
        if (
          canonical &&
          (!amount.equals(existing!.amount) || existing!.netAmount === null)
        )
          return null;
        const value = canonical
          ? new Prisma.Decimal(existing!.netAmount!)
          : grossWallet
            ? amount
            : netAmount;
        const updateData = canonical ? { status } : data;
        const before =
          existing?.status === 'COMPLETED'
            ? new Prisma.Decimal(
                grossWallet
                  ? existing.amount
                  : (existing.netAmount ?? existing.amount),
              )
            : new Prisma.Decimal(0);
        const after = status === 'COMPLETED' ? value : new Prisma.Decimal(0);
        let result;
        if (existing) {
          if (existing.status === status) return null;
          const updated = await tx.transaction.updateMany({
            where: { id: existing.id, status: existing.status },
            data: { ...updateData, previousStatus: existing.status },
          });
          if (!updated.count) return null;
          result = { ...existing, ...updateData };
        } else {
          result = await tx.transaction.create({
            data: {
              ...data,
              ...transactionPlatformTagData(platform.tag),
              ...(createdAt ? { createdAt } : {}),
              userId,
              domPaymentId: paymentId,
              domTransactionId: transactionId,
              acquirer: 'DOM',
              paymentMethod: /card|credit/i.test(row.payment_method ?? '')
                ? 'CREDIT_CARD'
                : 'PIX',
              installments: row.installments ?? 1,
            },
          });
        }
        const delta = after.minus(before);
        if (!delta.isZero()) {
          await applyWalletEntry(tx, {
            userId,
            action: `PLATFORM_SYNC_${status}`,
            source: 'PLATFORM_SYNC',
            platformTag: canonicalTransactionPlatformTag(platform.tag),
            balanceDelta: delta,
            transactionId: result.id,
            metadata: { tag: platform.tag, paymentId },
          });
        }
        return result;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        return false;
      throw error;
    }
    if (stored) this.events.emit(platform.tag, 'transaction', stored);
    return !!stored;
  }
}
