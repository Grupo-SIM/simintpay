import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CheckoutCartService } from './checkout-cart.service';
import { CaptureCheckoutCartDto } from './checkout-cart.dto';

@Controller('ofertas/public')
@ApiTags('Ofertas')
export class CartRecoveryPublicController {
  constructor(private readonly carts: CheckoutCartService) {}

  @Post(':code/cart')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Registra o carrinho abandonado quando o contato fica válido no checkout',
  })
  @ApiResponse({ status: 201 })
  capture(
    @Param('code') code: string,
    @Body() body: CaptureCheckoutCartDto,
    @Query() query: Record<string, string>,
  ) {
    return this.carts.capture(code, body, query);
  }

  @Get('retomada/:token')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Dados do link de retomada (oferta, contato e escolhas originais)',
  })
  async resume(@Param('token') token: string) {
    const resolved = await this.carts.resolveToken(token);
    if (!resolved)
      throw new NotFoundException('Link inválido ou compra já concluída');
    return resolved;
  }
}
