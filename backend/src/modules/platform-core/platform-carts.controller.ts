import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  SetMetadata,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  MAX_CART_ITEMS,
  cartOfferIssue,
  commonMethods,
  generateCartCode,
} from '../offer/cart';
import {
  resolveAffiliateCode,
  similarAffiliateCodes,
} from '../affiliate/affiliate-code';
import { PlatformAuthGuard } from './platform-auth.guard';
import type { PlatformContext } from './platform-context.service';
import { AFFILIATE_CODE_PATTERN } from './payment-tracking';

class CartItemDto {
  @ApiProperty()
  @IsString()
  offerId!: string;
  @ApiPropertyOptional({ description: 'Afiliado que trouxe este item' })
  @IsOptional()
  @Matches(AFFILIATE_CODE_PATTERN)
  affiliateCode?: string;
}
class CartDto {
  @ApiProperty({ type: () => [CartItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_CART_ITEMS)
  @ArrayUnique((item: CartItemDto) => item.offerId)
  @ValidateNested({ each: true })
  @Type(() => CartItemDto)
  items!: CartItemDto[];
}

type Request = { platformContext: PlatformContext };

/** Carrinhos da plataforma: uma compra com ofertas de um ou mais vendedores. */
@Controller('platforms/:tag/carts')
@UseGuards(PlatformAuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class PlatformCartsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Todo item precisa poder ser vendido agora e pago pelo mesmo meio. */
  private async itemsData(req: Request, items: readonly CartItemDto[]) {
    const { tag } = req.platformContext;
    const found = await this.prisma.offer.findMany({
      where: { id: { in: items.map((i) => i.offerId) }, platformTag: tag },
    });
    const offers = items.map((item) => {
      const offer = found.find((o) => o.id === item.offerId);
      if (!offer) throw new NotFoundException('Oferta não encontrada');
      const issue = cartOfferIssue(offer, tag);
      if (issue) throw new BadRequestException(`"${offer.name}" ${issue}`);
      return offer;
    });
    if (!commonMethods(offers).length)
      throw new BadRequestException(
        'Os itens do carrinho não têm um meio de pagamento em comum',
      );
    const known = await similarAffiliateCodes(
      this.prisma,
      req.platformContext.id,
      items,
    );
    return items.map((item, position) => ({
      offerId: item.offerId,
      affiliateCode: item.affiliateCode
        ? resolveAffiliateCode(item.affiliateCode, item.offerId, known)
        : null,
      position,
    }));
  }

  private async response(req: Request, id: string) {
    const cart = await this.prisma.cart.findFirst({
      where: { id, platformTag: req.platformContext.tag },
      include: {
        items: {
          orderBy: { position: 'asc' },
          select: { offerId: true, affiliateCode: true },
        },
      },
    });
    if (!cart) throw new NotFoundException('Carrinho não encontrado');
    const base = process.env.SIMPAY_CHECKOUT_URL;
    if (!base) throw new BadRequestException('Checkout não configurado');
    const checkout = new URL(base);
    checkout.searchParams.set('carrinho', cart.code);
    const { platformTag: _tag, ...data } = cart;
    return { data, checkoutUrl: checkout.href };
  }

  @Post()
  @SetMetadata('platform-operation', 'catalog:write')
  async create(@Req() req: Request, @Body() body: CartDto) {
    const items = await this.itemsData(req, body.items);
    const cart = await this.prisma.cart.create({
      data: {
        code: generateCartCode(),
        platformTag: req.platformContext.tag,
        items: { create: items },
      },
    });
    return this.response(req, cart.id);
  }

  @Get(':id')
  @SetMetadata('platform-operation', 'catalog:read')
  get(@Req() req: Request, @Param('id') id: string) {
    return this.response(req, id);
  }

  /** Lista completa: adiciona, remove e reordena. O que já foi cobrado não muda. */
  @Put(':id')
  @SetMetadata('platform-operation', 'catalog:write')
  async replace(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: CartDto,
  ) {
    await this.response(req, id);
    const items = await this.itemsData(req, body.items);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${id} FOR UPDATE`;
      if (await tx.charge.count({ where: { cartId: id, status: 'PAID' } }))
        throw new BadRequestException('Este carrinho já foi pago');
      await tx.cartItem.deleteMany({ where: { cartId: id } });
      await tx.cartItem.createMany({
        data: items.map((item) => ({ ...item, cartId: id })),
      });
    });
    return this.response(req, id);
  }
}
