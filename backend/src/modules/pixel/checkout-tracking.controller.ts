import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { requestClient, type ClientRequest } from './checkout-context';
import { CheckoutTrackingService } from './checkout-tracking.service';

/** Public side of the checkout tracking. Neutral path: ad blockers bar "pixel" and "track". */
@Controller('ofertas/public/:code/rastreio')
@ApiTags('Ofertas')
export class CheckoutTrackingController {
  constructor(private readonly service: CheckoutTrackingService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Pixels e eventos que o checkout desta oferta dispara (sem token)',
  })
  settings(@Param('code') code: string, @Query('aff') aff?: string) {
    return this.service.publicSettings(
      code,
      typeof aff === 'string' ? aff : undefined,
    );
  }

  @Post('eventos')
  @HttpCode(202)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({ summary: 'Registrar um evento de página do checkout' })
  async event(
    @Param('code') code: string,
    @Body() body: unknown,
    @Req() req: ClientRequest,
  ) {
    await this.service.browserEvent(code, body, requestClient(req));
    return { data: { accepted: true } };
  }
}
