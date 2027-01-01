import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { findOfferByCodeOrId } from '../offer/find-offer-by-code-or-id';
import { isCartCode, loadCart } from '../offer/cart';
import { brazilOffsetForPhone, nextWindowTime } from './cart-recovery.schedule';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';
import type { CaptureCheckoutCartDto } from './checkout-cart.dto';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newResumeToken(): string {
  return randomBytes(32).toString('base64url');
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

type OfferForCart = {
  id: string;
  code: string;
  name: string;
  amountCents: number;
  ownerUserId: string;
  platformTag: string | null;
  products: { amountCents: number; product: { name: string } }[];
  funnelItems: {
    productId: string;
    role: string;
    amountCents: number;
    isActive: boolean;
    product: { name: string; isActive: boolean };
  }[];
};

@Injectable()
export class CheckoutCartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CartRecoverySettingsService,
  ) {}

  private itemsOf(offer: OfferForCart, bumpCodes: string[]) {
    const chosen = new Set(bumpCodes);
    const items: {
      kind: string;
      productId: string | null;
      name: string;
      amountCents: number;
    }[] = offer.products.length
      ? offer.products.map((item) => ({
          kind: 'MAIN',
          productId: null,
          name: item.product.name,
          amountCents: item.amountCents,
        }))
      : [
          {
            kind: 'MAIN',
            productId: null,
            name: offer.name,
            amountCents: offer.amountCents,
          },
        ];
    for (const funnel of offer.funnelItems) {
      if (
        funnel.role !== 'BUMP' ||
        !funnel.isActive ||
        !funnel.product.isActive ||
        !chosen.has(funnel.productId)
      )
        continue;
      items.push({
        kind: 'BUMP',
        productId: funnel.productId,
        name: funnel.product.name,
        amountCents: funnel.amountCents,
      });
    }
    return items;
  }

  async capture(
    code: string,
    input: CaptureCheckoutCartDto,
    queryTracking: Record<string, string>,
  ) {
    const phone = normalizePhone(input.customerPhone);
    if (phone.length < 10 || phone.length > 13)
      throw new BadRequestException('Telefone inválido');

    let offerId: string | null = null;
    let cartId: string | null = null;
    let platformTag: string | null = null;
    let sellerUserId: string;
    let items: {
      kind: string;
      productId: string | null;
      name: string;
      amountCents: number;
    }[];
    let voucherCode: string | null = input.voucherCode ?? null;

    if (isCartCode(code)) {
      const sale = await loadCart(this.prisma, code);
      const cartRow = await this.prisma.cart.findUnique({
        where: { code },
        select: { id: true, platformTag: true },
      });
      if (!cartRow) throw new NotFoundException('Carrinho não encontrado');
      cartId = cartRow.id;
      platformTag = cartRow.platformTag;
      sellerUserId = sale.sale.ownerUserId;
      items = sale.items.map((item) => ({
        kind: 'MAIN',
        productId: null,
        name: item.offer.name,
        amountCents: item.offer.amountCents,
      }));
      const chosen = new Set(input.bumpCodes ?? []);
      for (const funnel of sale.funnel) {
        if (funnel.role !== 'BUMP' || !chosen.has(funnel.productId)) continue;
        items.push({
          kind: 'BUMP',
          productId: funnel.productId,
          name: funnel.name,
          amountCents: funnel.amountCents,
        });
      }
      voucherCode = null;
    } else {
      const found = await findOfferByCodeOrId(this.prisma, code);
      if (!found) throw new NotFoundException('Oferta não encontrada');
      const full = await this.prisma.offer.findUnique({
        where: { id: found.id },
        select: {
          id: true,
          code: true,
          name: true,
          amountCents: true,
          ownerUserId: true,
          platformTag: true,
          isActive: true,
          expiresAt: true,
          renewalMode: true,
          products: {
            select: { amountCents: true, product: { select: { name: true } } },
          },
          funnelItems: {
            where: { role: 'BUMP' },
            select: {
              productId: true,
              role: true,
              amountCents: true,
              isActive: true,
              product: { select: { name: true, isActive: true } },
            },
          },
        },
      });
      if (
        !full ||
        !full.isActive ||
        (full.expiresAt && full.expiresAt <= new Date()) ||
        full.renewalMode !== 'NONE'
      )
        throw new NotFoundException('Oferta não encontrada');
      offerId = full.id;
      platformTag = full.platformTag;
      sellerUserId = full.ownerUserId;
      items = this.itemsOf(full, input.bumpCodes ?? []);
    }

    const amountCents = items.reduce((sum, item) => sum + item.amountCents, 0);
    const tracking = { ...queryTracking, ...(input.tracking ?? {}) };
    const affiliateCode =
      typeof tracking.aff === 'string' && tracking.aff.trim()
        ? tracking.aff.trim()
        : null;
    // Only who already holds the token updates its cart: matching by phone would hand the
    // buyer's link (and data) to anyone who types that number.
    const existing = input.recoveryToken
      ? await this.prisma.checkoutCart.findFirst({
          where: {
            tokenHash: hashToken(input.recoveryToken),
            offerId,
            cartId,
            recoveredTransactionId: null,
            deletedAt: null,
          },
          select: { id: true },
        })
      : null;

    const data = {
      offerId,
      cartId,
      platformTag,
      sellerUserId,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerPhone: phone,
      customerDocument: input.customerDocument ?? null,
      items,
      amountCents,
      affiliateCode,
      voucherCode,
      bumpCodes: input.bumpCodes ?? [],
      tracking,
    };
    if (existing && input.recoveryToken) {
      await this.prisma.checkoutCart.update({
        where: { id: existing.id },
        data,
      });
      return { cartId: existing.id, token: input.recoveryToken };
    }
    const token = newResumeToken();
    const cart = await this.prisma.checkoutCart.create({
      data: { ...data, tokenHash: hashToken(token), resumeToken: token },
    });
    return { cartId: cart.id, token };
  }

  /** The link has no expiry: it works until the sale is paid (or the cart is purged). */
  async resolveToken(token: string) {
    const cart = await this.prisma.checkoutCart.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!cart || cart.deletedAt || cart.recoveredTransactionId) return null;
    let offerCode: string | null = null;
    let cartCode: string | null = null;
    if (cart.offerId) {
      const offer = await this.prisma.offer.findUnique({
        where: { id: cart.offerId },
        select: { code: true, isActive: true, expiresAt: true },
      });
      if (
        !offer ||
        !offer.isActive ||
        (offer.expiresAt && offer.expiresAt <= new Date())
      )
        return null;
      offerCode = offer.code;
    } else if (cart.cartId) {
      const multi = await this.prisma.cart.findUnique({
        where: { id: cart.cartId },
        select: { code: true },
      });
      if (!multi) return null;
      cartCode = multi.code;
    } else {
      return null;
    }
    return {
      offerCode,
      cartCode,
      platformTag: cart.platformTag,
      customer: {
        name: cart.customerName,
        email: cart.customerEmail,
        document: cart.customerDocument,
        phone: cart.customerPhone,
      },
      bumpCodes: cart.bumpCodes,
      voucherCode: cart.voucherCode,
      affiliateCode: cart.affiliateCode,
    };
  }

  /**
   * Links the sale to its cart inside the charge transaction, before the gateway is called: an
   * approved card settles immediately and the recovery share needs the link by then.
   */
  async linkSale(
    tx: Pick<Prisma.TransactionClient, 'checkoutCart'>,
    token: string,
    sale: {
      offerId?: string;
      cartId?: string;
      transactionId: string;
      chargeId: string;
      method: string;
    },
  ) {
    await tx.checkoutCart.updateMany({
      where: {
        tokenHash: hashToken(token),
        offerId: sale.offerId ?? null,
        cartId: sale.cartId ?? null,
        recoveredTransactionId: null,
        deletedAt: null,
      },
      data: {
        transactionId: sale.transactionId,
        chargeId: sale.chargeId,
        method: sale.method,
      },
    });
  }

  /** Stage of the payment; a declined card brings the first message forward. */
  async updateStep(transactionId: string, step: string, now = new Date()) {
    const cart = await this.prisma.checkoutCart.findFirst({
      where: { transactionId, recoveredTransactionId: null },
      select: {
        id: true,
        sellerUserId: true,
        platformTag: true,
        customerPhone: true,
      },
    });
    if (!cart) return;
    await this.prisma.checkoutCart.update({
      where: { id: cart.id },
      data: { step },
    });
    if (step !== 'CARD_DECLINED') return;
    const { effective } = await this.settings.resolveFor(cart);
    const due = nextWindowTime(
      new Date(now.getTime() + effective.declinedStep1Minutes * 60_000),
      brazilOffsetForPhone(cart.customerPhone),
      effective.windowStartHour,
      effective.windowEndHour,
    );
    await this.prisma.recoverySequence.updateMany({
      where: {
        cartId: cart.id,
        state: 'ACTIVE',
        nextStep: 1,
        nextStepAt: { gt: due },
      },
      data: { nextStepAt: due },
    });
  }
}
