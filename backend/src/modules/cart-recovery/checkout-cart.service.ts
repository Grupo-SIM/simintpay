import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { findOfferByCodeOrId } from '../offer/find-offer-by-code-or-id';
import { isCartCode, loadCart } from '../offer/cart';
import type { CaptureCheckoutCartDto } from './checkout-cart.dto';

export const RESUME_TOKEN_DAYS = 7;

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
  constructor(private readonly prisma: PrismaService) {}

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

    if (isCartCode(code)) {
      const sale = await loadCart(this.prisma, code);
      if (!sale) throw new NotFoundException('Carrinho não encontrado');
      throw new BadRequestException(
        'Recuperação de carrinho multi-oferta ainda não é suportada',
      );
    }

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

    const items = this.itemsOf(full, input.bumpCodes ?? []);
    const amountCents = items.reduce((sum, item) => sum + item.amountCents, 0);
    const tracking = { ...queryTracking, ...(input.tracking ?? {}) };
    const affiliateCode =
      typeof tracking.aff === 'string' && tracking.aff.trim()
        ? tracking.aff.trim()
        : null;
    const step = input.step ?? 'FORM';
    const now = new Date();
    const token = newResumeToken();
    const tokenHash = hashToken(token);
    const tokenExpiresAt = new Date(
      now.getTime() + RESUME_TOKEN_DAYS * 24 * 60 * 60 * 1000,
    );
    const recentSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const existing = await this.prisma.checkoutCart.findFirst({
      where: {
        offerId: full.id,
        sellerUserId: full.ownerUserId,
        customerPhone: phone,
        recoveredTransactionId: null,
        deletedAt: null,
        createdAt: { gte: recentSince },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    const data = {
      offerId: full.id,
      platformTag: full.platformTag,
      sellerUserId: full.ownerUserId,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerPhone: phone,
      customerDocument: input.customerDocument ?? null,
      step,
      items,
      amountCents,
      affiliateCode,
      voucherCode: input.voucherCode ?? null,
      bumpCodes: input.bumpCodes ?? [],
      method: input.method ?? null,
      tracking,
      tokenHash,
      resumeToken: token,
      tokenExpiresAt,
      transactionId: input.transactionId ?? undefined,
      chargeId: input.chargeId ?? undefined,
    };
    const cart = existing
      ? await this.prisma.checkoutCart.update({
          where: { id: existing.id },
          data,
        })
      : await this.prisma.checkoutCart.create({ data });

    return {
      cartId: cart.id,
      token,
      expiresAt: tokenExpiresAt,
    };
  }

  async resolveToken(token: string) {
    const cart = await this.prisma.checkoutCart.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (
      !cart ||
      cart.deletedAt ||
      cart.tokenExpiresAt <= new Date() ||
      cart.recoveredTransactionId
    )
      return null;
    const offer = cart.offerId
      ? await this.prisma.offer.findUnique({
          where: { id: cart.offerId },
          select: { code: true, isActive: true, expiresAt: true },
        })
      : null;
    if (
      !offer ||
      !offer.isActive ||
      (offer.expiresAt && offer.expiresAt <= new Date())
    )
      return null;
    return {
      offerCode: offer.code,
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
      expiresAt: cart.tokenExpiresAt,
    };
  }

  /** Links a charge/transaction created by the checkout that owns the token. */
  async attachCharge(
    token: string,
    info: {
      chargeId?: string | null;
      transactionId?: string | null;
      step?: string;
      method?: string | null;
    },
  ) {
    const cart = await this.prisma.checkoutCart.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, tokenExpiresAt: true, deletedAt: true },
    });
    if (!cart || cart.deletedAt || cart.tokenExpiresAt <= new Date()) return;
    await this.prisma.checkoutCart.update({
      where: { id: cart.id },
      data: {
        ...(info.chargeId ? { chargeId: info.chargeId } : {}),
        ...(info.transactionId ? { transactionId: info.transactionId } : {}),
        ...(info.step ? { step: info.step } : {}),
        ...(info.method !== undefined ? { method: info.method } : {}),
      },
    });
  }
}
