import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  sendLinkDelivery,
  type LinkDelivery,
  type PurchasedItem,
} from './offer-delivery';
import { recordVoucherUsageOnce } from '../../application/use-cases/voucher/voucher-offer';
import type { Charge, Offer, Transaction } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { readProductFiles } from './offer-products';
import { EmailService } from '../../infrastructure/email/email.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import {
  onChargePartiallyRefunded,
  onChargeSettled,
  type ChargePartiallyRefundedEvent,
  type ChargeSettledEvent,
} from '../billing-core/charge-settlement';
import {
  closingRefundAmounts,
  partialRefundEvents,
  refundReaisFields,
} from '../platform-core/refund-events';
import { isReactivationCharge } from '../billing-core/contract-advance';
import { readOfferFulfillment, type ChargeItem } from './offer-fulfillment';
import {
  OFFER_SALES_EVENT_OUTBOX,
  type OfferSalesEventOutbox,
} from './offer-sales-event-outbox';
import {
  subscriptionActivatedPayload,
  subscriptionExpiredPayload,
} from './offer-subscription-event';
import {
  purchaseWebhookBody,
  subscriptionExpiredWebhookBody,
  subscriptionWebhookBody,
  type LegacyWebhookEvent,
} from './offer-legacy-webhook';
import { OfferLegacyWebhookSender } from './offer-legacy-webhook.sender';

export type DeliveryStep =
  | 'email'
  | 'subscriptionActivated'
  | 'subscriptionRenewed'
  | 'subscriptionExpired'
  | 'webhookApproved'
  | 'webhookRefunded'
  | 'webhookChargeback'
  | `webhookPartiallyRefunded:${number}`
  | 'webhookActivated'
  | 'webhookRenewed'
  | 'webhookExpired';

/** Marker step of each legacy link webhook event. */
export const WEBHOOK_STEPS: Record<
  Exclude<LegacyWebhookEvent, 'purchase_partially_refunded'>,
  DeliveryStep
> = {
  purchase_approved: 'webhookApproved',
  purchase_refunded: 'webhookRefunded',
  chargeback: 'webhookChargeback',
  subscription_activated: 'webhookActivated',
  subscription_renewed: 'webhookRenewed',
  subscription_expired: 'webhookExpired',
};

/** Marcador de entrega por Charge (`Charge.snapshot.fulfillment.<step>`). */
export interface FulfillmentMarkers {
  /** true quando este chamador ganhou o passo; false se outro já o fez/está fazendo. */
  claim(chargeId: string, step: DeliveryStep): Promise<boolean>;
  release(chargeId: string, step: DeliveryStep): Promise<void>;
}

@Injectable()
export class PrismaFulfillmentMarkers implements FulfillmentMarkers {
  constructor(private readonly prisma: PrismaService) {}

  async claim(chargeId: string, step: DeliveryStep) {
    const changed = await this.prisma.$executeRaw`
      UPDATE "Charge"
      SET "snapshot" = jsonb_set(
        jsonb_set(COALESCE("snapshot", '{}'::jsonb), '{fulfillment}', COALESCE("snapshot"->'fulfillment', '{}'::jsonb)),
        ARRAY['fulfillment', ${step}]::text[],
        to_jsonb(to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      )
      WHERE "id" = ${chargeId} AND ("snapshot" #> ARRAY['fulfillment', ${step}]::text[]) IS NULL`;
    return changed === 1;
  }

  async release(chargeId: string, step: DeliveryStep) {
    await this.prisma.$executeRaw`
      UPDATE "Charge"
      SET "snapshot" = "snapshot" #- ARRAY['fulfillment', ${step}]::text[]
      WHERE "id" = ${chargeId}`;
  }
}

/** Tempo para o commit de quem liquidou aparecer; depois disso desiste e registra. */
// Os últimos intervalos cobrem um receptor de webhook fora do ar por alguns minutos.
const RETRY_DELAYS_MS = [250, 1_000, 4_000, 15_000, 60_000, 300_000];

export type DeliveryOutcome = 'done' | 'retry' | 'skipped';

/**
 * Entrega da oferta paga: e-mail com arquivos/mensagem, reaproveitando os helpers do link legado. Idempotente por Charge.
 */
@Injectable()
export class OfferFulfillmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OfferFulfillmentService.name);
  private off: (() => void) | null = null;
  private offPartial: (() => void) | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PrismaFulfillmentMarkers)
    private readonly markers: FulfillmentMarkers,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly storage?: StorageService,
    @Optional()
    @Inject(OFFER_SALES_EVENT_OUTBOX)
    private readonly outbox?: OfferSalesEventOutbox,
    @Optional() private readonly webhooks?: OfferLegacyWebhookSender,
  ) {}

  onModuleInit() {
    this.off = onChargeSettled((event) => this.schedule(event));
    this.offPartial = onChargePartiallyRefunded((event) =>
      this.schedulePartialRefund(event),
    );
  }

  onModuleDestroy() {
    this.off?.();
    this.offPartial?.();
    for (const t of this.timers) clearTimeout(t);
  }

  /** Agenda a entrega para depois do commit de quem liquida (o ouvinte roda dentro dele). */
  schedule(event: ChargeSettledEvent, attempt = 0) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.deliver(event)
        .then((outcome) => {
          if (outcome === 'retry' && attempt + 1 < RETRY_DELAYS_MS.length)
            this.schedule(event, attempt + 1);
          else if (outcome === 'retry')
            this.logger.warn(
              `[OfferFulfillment] Entrega da tx ${event.transactionId} ainda pendente após as tentativas; descartada`,
            );
        })
        .catch((err: unknown) =>
          this.logger.error(
            `[OfferFulfillment] Falha (tx=${event.transactionId}): ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }, RETRY_DELAYS_MS[attempt]);
    timer.unref?.();
    this.timers.add(timer);
  }

  async deliver(event: ChargeSettledEvent): Promise<DeliveryOutcome> {
    const charge = await this.prisma.charge.findUnique({
      where: { transactionId: event.transactionId },
    });
    if (!charge?.offerId && !charge?.cartId) return 'skipped';
    const tx = await this.prisma.transaction.findUnique({
      where: { id: event.transactionId },
    });
    if (!tx) return 'skipped';
    const refunded = event.kind === 'REFUNDED';
    // Só age depois que o commit de quem liquidou ficou visível.
    if (!refunded && charge.status !== 'PAID') return 'retry';
    if (refunded && !['REFUNDED', 'CHARGEBACK'].includes(tx.status))
      return 'retry';

    const snap = (charge.snapshot ?? {}) as {
      items?: ChargeItem[];
      voucher?: {
        voucherId: string;
        originalAmountCents: number;
        discountAmountCents: number;
        finalAmountCents: number;
      };
    };
    // O cupom só consome um uso depois do pagamento aprovado; repetir o evento não conta de novo.
    if (!refunded && snap.voucher?.voucherId)
      await this.recordVoucherUse(charge, tx, snap.voucher);
    if (!charge.offerId) return this.deliverCart(charge, tx, refunded);
    const offer = await this.prisma.offer.findUnique({
      where: { id: charge.offerId },
    });
    if (!offer) return 'skipped';
    const items: ChargeItem[] = snap.items?.length
      ? snap.items
      : [
          {
            role: 'MAIN',
            offerId: offer.id,
            title: offer.name,
            amountCents: offer.amountCents,
          },
        ];
    const delivery = await this.buildDelivery(offer, items);

    if (!refunded && charge.customerEmail && this.email) {
      await this.once(charge.id, 'email', async () => {
        const sent = await sendLinkDelivery(
          { email: this.email!, storage: this.storage, logger: this.logger },
          {
            email: charge.customerEmail!,
            name: charge.customerName,
            transactionId: tx.id,
          },
          delivery,
        );
        return sent;
      });
    }

    // `subscription_activated`: quando o contrato é ATIVADO, isto é, no PRIMEIRO ciclo pago
    // (offer-subscribe, offer-checkout, webhook da DOM) e na cobrança de reativação de um
    // contrato suspenso (offer-renewal). Renovação de ciclo não reemite. Idempotente por
    // contrato e ativação: marcador na Charge mais o `eventId` do outbox. A liquidação do
    // líquido (netAmount) pode aparecer um instante depois; sem ele o passo tenta de novo.
    let activated = false;
    const recurring =
      !refunded && Boolean(charge.contractId) && offer.renewalMode !== 'NONE';
    if (recurring) {
      const first = await this.prisma.charge.findFirst({
        where: { contractId: charge.contractId!, status: 'PAID' },
        orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      activated = first?.id === charge.id || isReactivationCharge(charge);
      if (activated && this.outbox) {
        if (tx.netAmount === null) return 'retry';
        await this.once(charge.id, 'subscriptionActivated', () =>
          this.outbox!.enqueue({
            platformTag: offer.platformTag,
            event: 'subscription_activated',
            orderId: tx.id,
            occurredAt: charge.paidAt ?? new Date(),
            payload: subscriptionActivatedPayload({ offer, charge, tx }),
          }),
        );
      }
    }

    // `subscription_renewed`: cada ciclo pago depois da ativação. `orderId` é a transação do ciclo
    // (único por ciclo); o mesmo corpo da ativação serve aos dois receptores (centavos e reais).
    if (recurring && !activated && this.outbox) {
      if (tx.netAmount === null) return 'retry';
      await this.once(charge.id, 'subscriptionRenewed', () =>
        this.outbox!.enqueue({
          platformTag: offer.platformTag,
          event: 'subscription_renewed',
          orderId: tx.id,
          occurredAt: charge.paidAt ?? new Date(),
          payload: subscriptionActivatedPayload({ offer, charge, tx }),
        }),
      );
    }

    return (await this.notifyOfferWebhook({
      offer,
      charge,
      tx,
      delivery,
      refunded,
      recurring,
      activated,
    }))
      ? 'done'
      : 'retry';
  }

  /**
   * Carrinho: um e-mail com o material de todos os itens. Os avisos saem pelo canal assinado da
   * plataforma; não há URL própria de oferta a chamar.
   */
  private async deliverCart(
    charge: Charge,
    tx: Transaction,
    refunded: boolean,
  ): Promise<DeliveryOutcome> {
    if (refunded || !charge.customerEmail || !this.email) return 'done';
    const { items = [] } = (charge.snapshot ?? {}) as { items?: ChargeItem[] };
    const delivery = await this.buildDelivery(
      {
        id: charge.cartId!,
        name: items[0]?.title ?? 'Sua compra',
        amountCents: charge.amountCents,
        fulfillment: null,
      },
      items,
    );
    let sent = false;
    const claimed = await this.markers.claim(charge.id, 'email');
    if (!claimed) return 'done';
    try {
      const empty =
        !delivery.body && !delivery.files.length && !delivery.redirectUrl;
      sent =
        empty ||
        (await sendLinkDelivery(
          { email: this.email, storage: this.storage, logger: this.logger },
          {
            email: charge.customerEmail,
            name: charge.customerName,
            transactionId: tx.id,
          },
          delivery,
        ));
    } finally {
      if (!sent) await this.markers.release(charge.id, 'email');
    }
    return sent ? 'done' : 'retry';
  }

  /**
   * Webhook do link (`Offer.metadata.webhookUrl`), no mesmo corpo do link legado. Um passo por
   * Charge e evento (marcador + retentativa). Devolve false para tentar de novo.
   */
  private async notifyOfferWebhook(input: {
    offer: Offer;
    charge: Charge;
    tx: Transaction;
    delivery: LinkDelivery;
    refunded: boolean;
    recurring: boolean;
    activated: boolean;
  }): Promise<boolean> {
    const { offer, charge, tx, delivery, refunded } = input;
    if (!this.webhooks) return true;
    const oneOff = offer.renewalMode === 'NONE';
    let event: Exclude<LegacyWebhookEvent, 'purchase_partially_refunded'>;
    if (refunded) {
      if (!oneOff) return true;
      event = tx.status === 'CHARGEBACK' ? 'chargeback' : 'purchase_refunded';
    } else if (oneOff) event = 'purchase_approved';
    else if (input.recurring)
      event = input.activated
        ? 'subscription_activated'
        : 'subscription_renewed';
    else return true;

    const body =
      event === 'purchase_approved' ||
      event === 'purchase_refunded' ||
      event === 'chargeback'
        ? purchaseWebhookBody({
            event,
            offer,
            charge,
            tx,
            // O pedido principal mantém o nome da oferta; só upsell/downsell traz o título dele.
            planName: delivery.kind === 'OFFER' ? delivery.title : offer.name,
            items: delivery.items,
            ...(event === 'purchase_refunded' || event === 'chargeback'
              ? {
                  refund: refundReaisFields(
                    closingRefundAmounts(tx, await this.refundRows(tx.id)),
                  ),
                }
              : {}),
          })
        : subscriptionWebhookBody({ event, offer, charge, tx });
    // Ciclo sem líquido liquidado ainda: espera (o líquido aparece logo depois da liquidação).
    if (
      event !== 'purchase_approved' &&
      event !== 'purchase_refunded' &&
      event !== 'chargeback'
    )
      if (tx.netAmount === null) return false;

    let failed = false;
    await this.once(charge.id, WEBHOOK_STEPS[event], async () => {
      // Sem destino próprio (ou já coberto pelo canal assinado) o marcador fecha mesmo assim.
      if (!this.webhooks!.target(offer, event)) return true;
      const ok = await this.webhooks!.send(offer, event, body);
      if (!ok) failed = true;
      return ok;
    });
    return !failed;
  }

  private async refundRows(transactionId: string) {
    // Fakes de teste sem a tabela de estornos tratam a venda como estornada de uma vez.
    return (
      (await this.prisma.transactionRefund?.findMany({
        where: { transactionId },
        orderBy: { sequence: 'asc' },
      })) ?? []
    );
  }

  /** Agenda o aviso de estorno parcial para depois do commit de quem registrou o estorno. */
  schedulePartialRefund(event: ChargePartiallyRefundedEvent, attempt = 0) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.deliverPartialRefund(event)
        .then((outcome) => {
          if (outcome === 'retry' && attempt + 1 < RETRY_DELAYS_MS.length)
            this.schedulePartialRefund(event, attempt + 1);
          else if (outcome === 'retry')
            this.logger.warn(
              `[OfferFulfillment] Aviso do estorno parcial #${event.refundSequence} da tx ${event.transactionId} pendente após as tentativas; descartado`,
            );
        })
        .catch((err: unknown) =>
          this.logger.error(
            `[OfferFulfillment] Falha no estorno parcial (tx=${event.transactionId}): ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }, RETRY_DELAYS_MS[attempt]);
    timer.unref?.();
    this.timers.add(timer);
  }

  /**
   * `purchase_partially_refunded` do webhook do link (avulso): um marcador por Charge e estorno
   * (`refundSequence`). Assinatura não tem estorno parcial avisado por este canal.
   */
  async deliverPartialRefund(
    event: ChargePartiallyRefundedEvent,
  ): Promise<DeliveryOutcome> {
    if (!this.webhooks) return 'skipped';
    const [charge, tx] = await Promise.all([
      this.prisma.charge.findUnique({
        where: { transactionId: event.transactionId },
      }),
      this.prisma.transaction.findUnique({
        where: { id: event.transactionId },
      }),
    ]);
    if (!charge?.offerId || !tx) return 'skipped';
    const offer = await this.prisma.offer.findUnique({
      where: { id: charge.offerId },
    });
    if (!offer || offer.renewalMode !== 'NONE') return 'skipped';
    const name = 'purchase_partially_refunded';
    if (!this.webhooks.target(offer, name)) return 'skipped';

    const rows = await this.refundRows(tx.id);
    const refund = partialRefundEvents(tx, rows).find(
      (r) => r.sequence === event.refundSequence,
    );
    // A refund that closed the sale is announced as `purchase_refunded` by the status flow.
    if (!refund)
      return rows.length < event.refundSequence ? 'retry' : 'skipped';

    const snap = (charge.snapshot ?? {}) as { items?: ChargeItem[] };
    const items: ChargeItem[] = snap.items?.length
      ? snap.items
      : [
          {
            role: 'MAIN',
            offerId: offer.id,
            title: offer.name,
            amountCents: offer.amountCents,
          },
        ];
    const delivery = await this.buildDelivery(offer, items);
    const body = purchaseWebhookBody({
      event: name,
      offer,
      charge,
      tx,
      planName: delivery.kind === 'OFFER' ? delivery.title : offer.name,
      items: delivery.items,
      refund: refundReaisFields(refund),
    });
    let failed = false;
    await this.once(
      charge.id,
      `webhookPartiallyRefunded:${refund.sequence}`,
      async () => {
        const ok = await this.webhooks!.send(offer, name, body);
        if (!ok) failed = true;
        return ok;
      },
    );
    return failed ? 'retry' : 'done';
  }

  /**
   * `subscription_expired`: contrato cancelado, suspenso ou encerrado. Marcador no último ciclo
   * pago (uma reativação paga abre um novo ciclo e permite avisar de novo).
   */
  async notifyContractExpired(contractId: string): Promise<boolean> {
    if (!this.webhooks && !this.outbox) return true;
    const contract = await this.prisma.billingContract.findUnique({
      where: { id: contractId },
      include: { offer: true },
    });
    if (!contract?.offer) return true;
    const last = await this.prisma.charge.findFirst({
      where: { contractId, status: 'PAID' },
      orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });
    if (!last) return true;
    const tx = last.transactionId
      ? await this.prisma.transaction.findUnique({
          where: { id: last.transactionId },
          select: { paymentMethod: true },
        })
      : null;
    const offer = contract.offer;
    let failed = false;

    // Canal assinado (durável): `eventId` por contrato + último ciclo pago + evento.
    if (this.outbox)
      await this.once(last.id, 'subscriptionExpired', async () => {
        const ok = await this.outbox!.enqueue({
          platformTag: offer.platformTag,
          event: 'subscription_expired',
          orderId: contract.id,
          eventKey: `${contract.id}:${last.id}`,
          occurredAt: new Date(),
          payload: subscriptionExpiredPayload({
            offer,
            contract,
            lastChargeId: last.id,
            paymentMethod: tx?.paymentMethod,
          }),
        });
        if (!ok) failed = true;
        return ok;
      });

    // URL própria da oferta (corpo legado, em reais). O marcador fecha também quando não há
    // destino próprio, para a varredura não selecionar o contrato de novo.
    if (this.webhooks) {
      const webhooks = this.webhooks;
      await this.once(last.id, WEBHOOK_STEPS.subscription_expired, async () => {
        if (!webhooks.target(offer, 'subscription_expired')) return true;
        const ok = await webhooks.send(
          offer,
          'subscription_expired',
          subscriptionExpiredWebhookBody({
            offer,
            contract,
            paymentMethod: tx?.paymentMethod,
          }),
        );
        if (!ok) failed = true;
        return ok;
      });
    }
    return !failed;
  }

  private async recordVoucherUse(
    charge: { customerEmail: string | null; customerDocument: string | null },
    tx: {
      id: string;
      customerEmail: string | null;
      customerDocument: string | null;
    },
    voucher: {
      voucherId: string;
      originalAmountCents: number;
      discountAmountCents: number;
      finalAmountCents: number;
    },
  ) {
    try {
      await recordVoucherUsageOnce(this.prisma as never, {
        voucherId: voucher.voucherId,
        transactionId: tx.id,
        customerEmail: charge.customerEmail ?? tx.customerEmail ?? '',
        customerDocument: charge.customerDocument ?? tx.customerDocument ?? '',
        originalAmount: voucher.originalAmountCents / 100,
        discountAmount: voucher.discountAmountCents / 100,
        finalAmount: voucher.finalAmountCents / 100,
      });
    } catch (err: unknown) {
      this.logger.error(
        `[OfferFulfillment] Uso do cupom não registrado (tx=${tx.id}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Executa o passo uma vez por Charge; falha devolve o marcador para uma nova tentativa. */
  private async once(
    chargeId: string,
    step: DeliveryStep,
    run: () => Promise<boolean>,
  ) {
    if (!(await this.markers.claim(chargeId, step))) return;
    try {
      if (!(await run())) await this.markers.release(chargeId, step);
    } catch (err: unknown) {
      await this.markers.release(chargeId, step);
      this.logger.warn(
        `[OfferFulfillment] ${step} falhou (charge=${chargeId}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Compõe a entrega de um pedido. Um pedido, um e-mail: todos os produtos principais e order
   * bumps do pedido entram juntos (arquivos, textos e título). Upsell/downsell são pedidos
   * próprios e levam só o material do item comprado.
   */
  private async buildDelivery(
    main: {
      id: string;
      name: string;
      amountCents: number;
      fulfillment: unknown;
    },
    items: ChargeItem[],
  ): Promise<LinkDelivery> {
    // Produtos/ofertas desativados depois da venda continuam sendo entregues (o comprador pagou).
    const productIds = items.flatMap((i) => (i.productId ? [i.productId] : []));
    const legacyOfferIds = items
      .filter((i) => !i.productId && i.offerId !== main.id)
      .map((i) => i.offerId);
    const [products, legacyOffers] = await Promise.all([
      productIds.length
        ? this.prisma.product.findMany({ where: { id: { in: productIds } } })
        : [],
      legacyOfferIds.length
        ? this.prisma.offer.findMany({ where: { id: { in: legacyOfferIds } } })
        : [],
    ]);
    const productById = new Map(products.map((p) => [p.id, p]));
    const offerById = new Map(legacyOffers.map((o) => [o.id, o]));
    const materialOf = (i: ChargeItem) => {
      const product = i.productId ? productById.get(i.productId) : undefined;
      if (product)
        return {
          body: product.emailBody,
          redirectUrl: product.redirectUrl,
          files: readProductFiles(product.files),
        };
      const f = readOfferFulfillment(
        i.offerId === main.id
          ? main.fulfillment
          : offerById.get(i.offerId)?.fulfillment,
      );
      return { body: f.emailBody, redirectUrl: f.redirectUrl, files: f.files };
    };
    const purchased = (i: ChargeItem): PurchasedItem => ({
      tipo:
        i.role === 'MAIN'
          ? 'PRINCIPAL'
          : i.role === 'BUMP'
            ? 'ORDER_BUMP'
            : i.role,
      ...(i.productId
        ? { produtoId: i.productId }
        : i.role === 'MAIN'
          ? {}
          : { offerId: i.offerId }),
      titulo: i.title,
      valor: i.amountCents / 100,
    });

    const funnel = items.find(
      (i) => i.role === 'UPSELL' || i.role === 'DOWNSELL',
    );
    if (funnel) {
      const m = materialOf(funnel);
      return {
        kind: 'OFFER',
        title: funnel.title,
        body: m.body,
        redirectUrl: m.redirectUrl,
        redirects: m.redirectUrl
          ? [{ title: funnel.title, url: m.redirectUrl }]
          : [],
        files: m.files,
        items: [purchased(funnel)],
      };
    }

    const mains = items.filter((i) => i.role === 'MAIN');
    const bumps = items.filter((i) => i.role === 'BUMP');
    const sold: ChargeItem[] = mains.length
      ? mains
      : [
          {
            role: 'MAIN',
            offerId: main.id,
            title: main.name,
            amountCents: main.amountCents,
          },
        ];
    const sections: string[] = [];
    for (const [index, item] of [...sold, ...bumps].entries()) {
      const body = materialOf(item).body;
      if (!body) continue;
      // Um único produto principal mantém o texto puro; os demais itens levam o título.
      sections.push(
        index === 0 && sold.length === 1 ? body : `— ${item.title} —\n${body}`,
      );
    }
    const redirects: { title: string; url: string }[] = [];
    for (const item of [...sold, ...bumps]) {
      const url = materialOf(item).redirectUrl;
      if (url && !redirects.some((r) => r.url === url))
        redirects.push({ title: item.title, url });
    }
    const extras = [...sold.slice(1), ...bumps];
    return {
      kind: 'MAIN',
      title: extras.length
        ? [main.name, ...extras.map((b) => b.title)].join(' + ')
        : main.name,
      body: sections.join('\n\n') || null,
      redirectUrl: redirects[0]?.url ?? null,
      redirects,
      files: [...sold, ...bumps].flatMap((i) => materialOf(i).files),
      items: [...sold, ...bumps].map(purchased),
    };
  }
}
