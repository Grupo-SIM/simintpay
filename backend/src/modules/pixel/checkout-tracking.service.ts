import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { phoneVariants } from '../cart-recovery/cart-recovery.schedule';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { platformIdOfOffer } from '../affiliate/affiliate-platform';
import { whereTransactionPlatform } from '../platform-core/transaction-platform';
import { snapshotFrom } from '../coproduction/coproduction';
import { findOfferByCodeOrId } from '../offer/find-offer-by-code-or-id';
import type { ChargeItem } from '../offer/offer-fulfillment';
import { loadFunnelSales } from '../offer/offer-sale-items';
import { paymentTracking } from '../platform-core/payment-tracking';
import type { CheckoutClient } from './checkout-context';
import {
  BROWSER_EVENTS,
  PAYMENT_EVENTS,
  checkoutSignals,
  consentAllows,
  readTrackingConfig,
  validateTrackingConfig,
  type BrowserEvent,
  type CheckoutEvent,
  type CheckoutTrackingConfig,
  type Consent,
  type PaymentEvent,
} from './checkout-tracking';
import { buildUserData, type CapiEvent, type CapiPerson } from './meta-capi';
import { PixelService, type PixelTarget } from './pixel.service';
import { selectPixels } from './select-pixels';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const trackedTransaction = {
  transaction: { include: { offer: true, charge: true } },
  platform: true,
} satisfies Prisma.CheckoutTrackingContextInclude;
type TrackedContext = Prisma.CheckoutTrackingContextGetPayload<{
  include: typeof trackedTransaction;
}>;
type Tracked = NonNullable<TrackedContext['transaction']>;
type Content = { id: string; quantity: 1; item_price: number };
type Outcome = 'pending' | 'test' | 'no_consent';

/** StartTrial não nasce de uma transação: é disparado quando o teste grátis começa. */
export const START_TRIAL_EVENT = 'StartTrial' as const;

/** Same ids the integrator uses, so Meta counts once while both sides send. */
const paymentEventId = (name: PaymentEvent, transactionId: string) =>
  `${name.toLowerCase()}_${transactionId}`;

const offerPageUrl = (code: string) => {
  const base = process.env.SIMPAY_CHECKOUT_URL;
  return base
    ? `${base.replace(/\/+$/, '')}/?oferta=${encodeURIComponent(code)}`
    : undefined;
};

/** Affiliate the sale was booked under (the one that earns the commission), never the raw link. */
function saleAffiliateCode(tx: Tracked): string | undefined {
  try {
    const snapshot = snapshotFrom(tx.financialSnapshot);
    return snapshot?.affiliate?.code ?? snapshot?.marginAffiliate?.code;
  } catch {
    return undefined;
  }
}

function customData(value: number, contents: Content[]) {
  return {
    value,
    currency: 'BRL',
    content_type: 'product',
    content_ids: contents.map((c) => c.id),
    contents,
    num_items: contents.length,
  };
}

/** What was sold: the main offer as one item, then each bump; a funnel sale is only its own item. */
function saleContents(tx: Tracked, contentId: string | null) {
  const snapshot = (tx.charge?.snapshot ?? {}) as {
    items?: ChargeItem[];
    baseAmountCents?: number;
    parentChargeId?: string;
  };
  const items = snapshot.items ?? [];
  const extra = items.filter((i) => i.role !== 'MAIN');
  const mainCents = items.length
    ? items
        .filter((i) => i.role === 'MAIN')
        .reduce((n, i) => n + i.amountCents, 0)
    : (snapshot.baseAmountCents ?? tx.offer!.amountCents);
  const contents: Content[] = extra.map((i) => ({
    id: i.productId ?? i.offerId,
    quantity: 1,
    item_price: i.amountCents / 100,
  }));
  const funnel = extra.find(
    (i) => i.role === 'UPSELL' || i.role === 'DOWNSELL',
  );
  if (!funnel)
    contents.unshift({
      id: contentId ?? tx.offer!.code,
      quantity: 1,
      item_price: mainCents / 100,
    });
  const rawCents = Math.round(
    contents.reduce((s, i) => s + i.item_price * 100, 0),
  );
  // Com cupom, `baseAmountCents` já traz o valor descontado; ajusta os itens para a soma bater com `value`.
  const valueCents =
    typeof snapshot.baseAmountCents === 'number' && snapshot.baseAmountCents > 0
      ? snapshot.baseAmountCents
      : rawCents;
  if (rawCents > 0 && valueCents !== rawCents && contents.length > 0) {
    let remaining = valueCents;
    for (let i = contents.length - 1; i >= 0; i--) {
      const share =
        i === 0
          ? remaining
          : Math.round((contents[i].item_price * 100 * valueCents) / rawCents);
      contents[i] = { ...contents[i], item_price: share / 100 };
      remaining -= share;
    }
  }
  return {
    contents,
    category: funnel ? funnel.role.toLowerCase() : undefined,
    parentChargeId: funnel ? snapshot.parentChargeId : undefined,
    valueCents,
  };
}

/** Events a sale has earned by its current state, each with its own time. Repeating them is harmless. */
export function paymentEvents(
  tx: Pick<
    Tracked,
    'status' | 'paymentMethod' | 'createdAt' | 'updatedAt' | 'paidAt'
  >,
  now = new Date(),
): { name: PaymentEvent; at: Date }[] {
  const card =
    tx.paymentMethod === 'CREDIT_CARD' || tx.paymentMethod === 'DEBIT_CARD';
  const past = (at: Date) => (at > now ? now : at);
  const events: { name: PaymentEvent; at: Date }[] = [
    { name: 'AddPaymentInfo', at: tx.createdAt },
  ];
  if (tx.paymentMethod === 'PIX')
    events.push({ name: 'PixGerado', at: tx.createdAt });
  if (tx.paymentMethod === 'BOLETO')
    events.push({ name: 'BoletoGerado', at: tx.createdAt });
  if (card && tx.status === 'FAILED')
    events.push({ name: 'CartaoRecusado', at: past(tx.updatedAt) });
  if (tx.status === 'COMPLETED')
    events.push({ name: 'Purchase', at: past(tx.paidAt ?? tx.updatedAt) });
  return events;
}

/**
 * Turns checkout facts into Meta events and queues them (`PixelEventOutbox`), one row per pixel. The
 * destination is decided once, when the event is born, by the shared precedence (`selectPixels`).
 */
@Injectable()
export class CheckoutTrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pixels: PixelService,
  ) {}

  // ── Panel (platform owner or admin) ───────────────────────────────────────

  async getConfig(actorId: string, platformId: string) {
    return this.prisma.$transaction(async (tx) => {
      const platform = await this.pixels.platformScope(tx, actorId, platformId);
      return { data: readTrackingConfig(platform.checkoutTracking) };
    });
  }

  async saveConfig(actorId: string, platformId: string, body: unknown) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Platform" WHERE id = ${platformId} FOR UPDATE`;
      const platform = await this.pixels.platformScope(tx, actorId, platformId);
      const input = validateTrackingConfig(body);
      if (
        readTrackingConfig(platform.checkoutTracking).version !== input.version
      )
        throw new ConflictException(
          'Rastreio alterado por outra sessão. Recarregue antes de salvar.',
        );
      const saved = { ...input, version: input.version + 1 };
      await tx.platform.update({
        where: { id: platformId },
        data: {
          checkoutTracking: {
            ...saved,
            schemaVersion: 2,
            actorId,
            updatedAt: new Date().toISOString(),
          },
        },
      });
      return { data: saved };
    });
  }

  async deliveries(actorId: string, platformId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.pixels.platformScope(tx, actorId, platformId);
      return this.recent(tx, { platformId });
    });
  }

  async offerDeliveries(actorId: string, offerId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.pixels.offerScope(tx, actorId, offerId);
      return this.recent(tx, { offerId });
    });
  }

  /** Delivery result of the checkout events of up to 100 sales (server-to-server, integrator only). */
  async deliveriesByOrder(platformId: string, orderId?: string | string[]) {
    const raw = Array.isArray(orderId) ? orderId : orderId ? [orderId] : [];
    const orderIds = [
      ...new Set(
        raw
          .flatMap((v) => (typeof v === 'string' ? v.split(',') : []))
          .map((v) => v.trim())
          .filter((v) => v.length > 0 && v.length <= 128),
      ),
    ].slice(0, 100);
    if (!orderIds.length) return { data: { events: [] } };
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.pixelEventOutbox.findMany({
        where: {
          platformId,
          transactionId: { in: orderIds },
        },
        orderBy: { id: 'desc' },
        select: {
          attempts: true,
          deliveredAt: true,
          eventId: true,
          eventName: true,
          lastError: true,
          level: true,
          pixelId: true,
          status: true,
          transactionId: true,
        },
      });
      return {
        data: {
          events: rows.map((r) => ({
            attempts: r.attempts,
            deliveredAt: r.deliveredAt ? r.deliveredAt.toISOString() : null,
            error: r.lastError ? r.lastError.slice(0, 500) : null,
            event: r.eventName,
            eventId: r.eventId,
            level: r.level,
            orderId: r.transactionId ?? '',
            pixelId: r.pixelId,
            status: r.status,
          })),
        },
      };
    });
  }

  /** LGPD erasure: wipe the checkout context (IP/UA) and cancel queued events of the subject's sales. */
  async eraseCheckoutTracking(
    platformId: string,
    email?: string,
    phone?: string,
  ) {
    if (!email && !phone)
      throw new BadRequestException('Informe e-mail ou telefone');
    // Either contact identifies the subject: the same person may have bought with only one of them.
    const subject: Prisma.TransactionWhereInput[] = [];
    if (email)
      subject.push({ customerEmail: { equals: email, mode: 'insensitive' } });
    if (phone) subject.push({ customerPhone: phone });
    return this.prisma.$transaction(async (tx) => {
      const { tag } = await tx.platform.findUniqueOrThrow({
        where: { id: platformId },
        select: { tag: true },
      });
      const sales = await tx.transaction.findMany({
        where: { ...whereTransactionPlatform(tag), OR: subject },
        select: { id: true },
      });
      const transactionIds = sales.map((s) => s.id);
      let contexts = 0;
      let events = 0;
      if (transactionIds.length) {
        const deleted = await tx.checkoutTrackingContext.deleteMany({
          where: { transactionId: { in: transactionIds } },
        });
        contexts = deleted.count;
        const cancelled = await tx.pixelEventOutbox.updateMany({
          where: {
            transactionId: { in: transactionIds },
            status: 'pending',
          },
          data: {
            status: 'cancelled',
            lastError: 'Exclusão de titular (LGPD)',
          },
        });
        events = cancelled.count;
      }
      const recoveryCarts = await tx.checkoutCart.findMany({
        where: {
          platformTag: tag,
          OR: [
            ...(email
              ? [
                  {
                    customerEmail: {
                      equals: email,
                      mode: 'insensitive' as const,
                    },
                  },
                ]
              : []),
            ...(phone ? [{ customerPhone: { in: phoneVariants(phone) } }] : []),
          ],
        },
        select: { id: true },
      });
      const recovery = recoveryCarts.length
        ? await tx.checkoutCart.deleteMany({
            where: { id: { in: recoveryCarts.map((c) => c.id) } },
          })
        : { count: 0 };
      return {
        data: {
          sales: sales.length,
          checkoutTrackingContextsDeleted: contexts,
          queuedEventsCancelled: events,
          recoveryCartsDeleted: recovery.count,
        },
      };
    });
  }

  private async recent(
    tx: Prisma.TransactionClient,
    where: { platformId: string } | { offerId: string },
  ) {
    const rows = await tx.pixelEventOutbox.findMany({
      where,
      orderBy: { id: 'desc' },
      take: 30,
      select: {
        id: true,
        eventName: true,
        level: true,
        pixelId: true,
        transactionId: true,
        status: true,
        attempts: true,
        lastError: true,
        eventAt: true,
        deliveredAt: true,
      },
    });
    return {
      data: { events: rows.map((r) => ({ ...r, id: String(r.id) })) },
    };
  }

  // ── Checkout page ─────────────────────────────────────────────────────────

  private async offerScope(code: string) {
    const offer = await findOfferByCodeOrId(this.prisma, code);
    if (!offer?.isActive) return null;
    const platformId = await platformIdOfOffer(
      this.prisma,
      offer.id,
      offer.platformTag ?? undefined,
    );
    const platform = platformId
      ? await this.prisma.platform.findUnique({
          where: { id: platformId },
          select: { checkoutTracking: true },
        })
      : null;
    // An offer outside any platform uses the defaults and only its own pixel.
    const config = readTrackingConfig(platform?.checkoutTracking);
    return { offer, platformId, config };
  }

  private async destinations(
    platformId: string | null,
    aff: string | undefined,
    offerId: string,
  ) {
    return selectPixels(
      platformId
        ? await this.pixels.targets(platformId, aff, offerId)
        : await this.pixels.standaloneTargets(offerId),
    );
  }

  async publicSettings(code: string, aff?: string) {
    const scope = await this.offerScope(code);
    const pixels = scope
      ? await this.destinations(scope.platformId, aff, scope.offer.id)
      : [];
    return {
      data: {
        pixels: pixels.map((p) => ({ pixelId: p.pixelId })),
        events: pixels.length ? scope!.config.events : [],
        consentMode: scope?.config.consentMode ?? 'unless-rejected',
      },
    };
  }

  /** The browser only says what happened; prices, items and the page address come from the server. */
  async browserEvent(code: string, body: unknown, client: CheckoutClient) {
    const input = (body && typeof body === 'object' ? body : {}) as Record<
      string,
      unknown
    >;
    const name = input.name as BrowserEvent;
    if (!BROWSER_EVENTS.includes(name))
      throw new BadRequestException('Evento inválido');
    if (typeof input.eventId !== 'string' || !UUID.test(input.eventId))
      throw new BadRequestException('Identificador do evento inválido');
    const scope = await this.offerScope(code);
    if (!scope || !scope.config.events.includes(name)) return;
    const signals = checkoutSignals(input.tracking);
    if (!consentAllows(scope.config.consentMode, signals.consent)) return;
    if (signals.isRenewal) return;
    if (name === 'InitiateCheckout' && signals.checkoutReported) return;
    const data = await this.browserData(name, input, scope.offer, signals);
    if (data === null) return;
    const tracking = paymentTracking(input.tracking);
    const targets = await this.destinations(
      scope.platformId,
      tracking.aff,
      scope.offer.id,
    );
    await this.enqueue(this.prisma, targets, {
      platformId: scope.platformId,
      offerId: scope.offer.id,
      name,
      eventId: input.eventId.toLowerCase(),
      at: new Date(),
      outcome: signals.isTest ? 'test' : 'pending',
      offerCode: scope.offer.code,
      person: { ...client, tracking },
      custom: data,
    });
  }

  /** Event data by name; null when the item or order does not belong to the offer. */
  private async browserData(
    name: BrowserEvent,
    input: Record<string, unknown>,
    offer: {
      id: string;
      ownerUserId: string;
      code: string;
      amountCents: number;
    },
    signals: { contentId: string | null },
  ): Promise<Record<string, unknown> | undefined | null> {
    if (name === 'PageView') return undefined;
    const main = signals.contentId ?? offer.code;
    const item = (id: string, cents: number) =>
      customData(cents / 100, [{ id, quantity: 1, item_price: cents / 100 }]);
    if (name === 'InitiateCheckout') return item(main, offer.amountCents);
    if (name === 'AddToCart') {
      const bump = (await loadFunnelSales(this.prisma, offer, 'BUMP')).find(
        (b) => b.productId === input.bump,
      );
      return bump ? item(bump.productId, bump.amountCents) : null;
    }
    if (typeof input.transactionId !== 'string') return null;
    const sale = await this.prisma.transaction.findFirst({
      where: {
        id: input.transactionId,
        offerId: offer.id,
        paymentMethod: 'PIX',
      },
      include: { offer: true, charge: true },
    });
    if (!sale) return null;
    const { contents, category, parentChargeId, valueCents } = saleContents(
      sale,
      signals.contentId,
    );
    let parentTransactionId: string | undefined;
    if (parentChargeId) {
      const parentCharge = await this.prisma.charge.findUnique({
        where: { id: parentChargeId },
        select: { transactionId: true },
      });
      parentTransactionId = parentCharge?.transactionId ?? undefined;
    }
    return {
      ...customData(valueCents / 100, contents),
      order_id: sale.id,
      ...(category ? { content_category: category } : {}),
      ...(parentChargeId ? { parent_charge_id: parentChargeId } : {}),
      ...(parentTransactionId
        ? { parent_transaction_id: parentTransactionId }
        : {}),
    };
  }

  // ── Payments ──────────────────────────────────────────────────────────────

  /**
   * Reads the sales whose state changed since last seen and queues what they earned. The mark and the
   * events commit together, so a failure is simply read again on the next run.
   */
  async capture(limit = 200): Promise<number> {
    const due = await this.prisma.$queryRaw<
      { transactionId: string }[]
    >`SELECT c."transactionId" FROM "CheckoutTrackingContext" c JOIN "Transaction" t ON t.id = c."transactionId"
      WHERE c."closedAt" IS NULL AND t.status <> 'DRAFT' AND c."seenStatus" IS DISTINCT FROM t.status::text
      ORDER BY c."createdAt" LIMIT ${limit}`;
    if (!due.length) return 0;
    const contexts = await this.prisma.checkoutTrackingContext.findMany({
      where: { transactionId: { in: due.map((d) => d.transactionId) } },
      include: trackedTransaction,
    });
    let failure: unknown;
    for (const context of contexts) {
      try {
        await this.captureSale(context);
      } catch (error) {
        // One broken sale must not hold the others.
        failure = error;
      }
    }
    if (failure) throw failure;
    return contexts.length;
  }

  private async captureSale(context: TrackedContext) {
    const { transaction: sale, platform } = context;
    const config = readTrackingConfig(platform?.checkoutTracking);
    // An event already born keeps its destination: a pixel saved later never receives it again.
    const born = new Set(
      (
        await this.prisma.pixelEventOutbox.findMany({
          where: {
            eventId: {
              in: PAYMENT_EVENTS.map((n) => paymentEventId(n, sale.id)),
            },
          },
          select: { eventId: true },
        })
      ).map((e) => e.eventId),
    );
    const events = paymentEvents(sale).filter(
      (e) =>
        config.events.includes(e.name) &&
        !born.has(paymentEventId(e.name, sale.id)),
    );
    const targets =
      sale.offer && events.length
        ? await this.destinations(
            context.platformId,
            saleAffiliateCode(sale),
            sale.offer.id,
          )
        : [];
    const closed = ['COMPLETED', 'REFUNDED', 'CHARGEBACK'].includes(
      sale.status,
    );
    await this.prisma.$transaction(async (tx) => {
      if (targets.length) {
        const consent = checkoutSignals({ consent: context.consent }).consent;
        const { contents, category, parentChargeId, valueCents } = saleContents(
          sale,
          context.contentId,
        );
        let parentTransactionId: string | undefined;
        if (parentChargeId) {
          const parentCharge = await this.prisma.charge.findUnique({
            where: { id: parentChargeId },
            select: { transactionId: true },
          });
          parentTransactionId = parentCharge?.transactionId ?? undefined;
        }
        const custom = {
          ...customData(valueCents / 100, contents),
          order_id: sale.id,
          payment_method: sale.paymentMethod.toLowerCase(),
          ...(category ? { content_category: category } : {}),
          ...(parentChargeId ? { parent_charge_id: parentChargeId } : {}),
          ...(parentTransactionId
            ? { parent_transaction_id: parentTransactionId }
            : {}),
        };
        for (const event of events)
          await this.enqueue(tx, targets, {
            platformId: context.platformId,
            offerId: sale.offer!.id,
            transactionId: sale.id,
            name: event.name,
            eventId: paymentEventId(event.name, sale.id),
            at: event.at,
            outcome: !consentAllows(config.consentMode, consent)
              ? 'no_consent'
              : context.isTest
                ? 'test'
                : 'pending',
            offerCode: sale.offer!.code,
            person: {
              email: sale.customerEmail,
              phone: sale.customerPhone,
              name: sale.customerName,
              ip: context.clientIp,
              userAgent: context.clientUserAgent,
              tracking: paymentTracking(sale.tracking),
            },
            custom,
          });
      }
      await tx.checkoutTrackingContext.update({
        where: { transactionId: sale.id },
        data: {
          seenStatus: sale.status,
          ...(closed ? { closedAt: new Date() } : {}),
        },
      });
    });
  }

  /**
   * Enfileira um StartTrial quando o teste grátis começa. Não há transação: o eventId deriva do contrato,
   * então repetir o início não duplica o evento na Meta.
   */
  async queueStartTrial(
    offer: { id: string; code: string },
    contractId: string,
    platformId: string | null,
    aff: string | undefined,
    person: CapiPerson,
    at: Date,
    isTest: boolean,
    consent: Consent,
    config: CheckoutTrackingConfig,
  ) {
    if (!config.events.includes(START_TRIAL_EVENT)) return;
    const targets = await this.destinations(platformId, aff, offer.id);
    if (!targets.length) return;
    const outcome = !consentAllows(config.consentMode, consent)
      ? 'no_consent'
      : isTest
        ? 'test'
        : 'pending';
    const eventId = `${START_TRIAL_EVENT.toLowerCase()}_${contractId}`;
    await this.enqueue(this.prisma, targets, {
      platformId,
      offerId: offer.id,
      transactionId: undefined,
      name: START_TRIAL_EVENT,
      eventId,
      at,
      outcome,
      offerCode: offer.code,
      person,
      custom: { value: 0, currency: 'BRL' },
    });
  }

  private async enqueue(
    db: Pick<Prisma.TransactionClient, 'pixelEventOutbox'>,
    targets: readonly PixelTarget[],
    input: {
      platformId: string | null;
      offerId: string;
      transactionId?: string;
      name: CheckoutEvent | typeof START_TRIAL_EVENT;
      eventId: string;
      at: Date;
      outcome: Outcome;
      offerCode: string;
      person: CapiPerson;
      custom?: Record<string, unknown>;
    },
  ) {
    if (!targets.length) return;
    const event: CapiEvent = {
      event_name: input.name,
      event_id: input.eventId,
      event_time: Math.floor(input.at.getTime() / 1000),
      // `website` requires the user agent.
      action_source: input.person.userAgent ? 'website' : 'system_generated',
      event_source_url: offerPageUrl(input.offerCode),
      user_data: buildUserData(input.person, input.at),
      custom_data: input.custom,
    };
    await db.pixelEventOutbox.createMany({
      data: targets.map((t) => ({
        eventId: input.eventId,
        eventName: input.name,
        pixelId: t.pixelId,
        scopeKey: t.scopeKey,
        level: t.level,
        platformId: input.platformId,
        offerId: input.offerId,
        transactionId: input.transactionId ?? null,
        status: input.outcome,
        // Test and refused events are only counted: no personal data is kept.
        ...(input.outcome === 'pending'
          ? {
              // Round trip drops the undefined fields.
              payload: JSON.parse(
                JSON.stringify(event),
              ) as Prisma.InputJsonObject,
            }
          : {}),
        eventAt: input.at,
      })),
      skipDuplicates: true,
    });
  }
}
