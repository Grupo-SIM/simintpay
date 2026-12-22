import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Put,
  Query,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CoproductionSessionGuard } from '../coproduction/coproduction-session.guard';
import { CurrentUser } from '../../infrastructure/security/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import { PlatformAuthGuard } from '../platform-core/platform-auth.guard';
import type { PlatformContext } from '../platform-core/platform-context.service';
import { PixelService } from './pixel.service';

/**
 * Meta pixels of a platform, an offer and an affiliate. Session only: integration tokens never
 * configure them. The path avoids "pixel", "afiliado" and "affiliate" on purpose (ad blockers such as
 * EasyList/EasyPrivacy block them with `net::ERR_BLOCKED_BY_CLIENT`); `rastreio` sits under `comissoes`.
 */
@Controller('comissoes/rastreio')
@UseGuards(JwtAuthGuard, CoproductionSessionGuard)
export class PixelController {
  constructor(private readonly service: PixelService) {}

  @Get('plataformas/:platformId')
  @Header('Cache-Control', 'no-store')
  getPlatform(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
  ) {
    return this.service.getPlatform(actor.sub, id);
  }

  @Put('plataformas/:platformId')
  @Header('Cache-Control', 'no-store')
  savePlatform(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Body() body: unknown,
  ) {
    return this.service.savePlatform(actor.sub, id, body);
  }

  @Get('ofertas/:id')
  @Header('Cache-Control', 'no-store')
  getOffer(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.service.getOffer(actor.sub, id);
  }

  @Put('ofertas/:id')
  @Header('Cache-Control', 'no-store')
  saveOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.saveOffer(actor.sub, id, body);
  }

  @Get('plataformas/:platformId/codigos')
  @Header('Cache-Control', 'no-store')
  listAffiliates(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
  ) {
    return this.service.listAffiliates(actor.sub, id);
  }

  @Get('plataformas/:platformId/codigos/:code')
  @Header('Cache-Control', 'no-store')
  getAffiliate(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('code') code: string,
  ) {
    return this.service.getAffiliate(actor.sub, id, code);
  }

  @Put('plataformas/:platformId/codigos/:code')
  @Header('Cache-Control', 'no-store')
  saveAffiliate(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('code') code: string,
    @Body() body: unknown,
  ) {
    return this.service.saveAffiliate(actor.sub, id, code, body);
  }

  @Get('meus')
  @Header('Cache-Control', 'no-store')
  mine(@CurrentUser() actor: JwtPayload) {
    return this.service.mine(actor.sub);
  }

  @Get('meus/:platformId')
  @Header('Cache-Control', 'no-store')
  getMine(@CurrentUser() actor: JwtPayload, @Param('platformId') id: string) {
    return this.service.getMine(actor.sub, id);
  }

  @Put('meus/:platformId')
  @Header('Cache-Control', 'no-store')
  saveMine(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Body() body: unknown,
  ) {
    return this.service.saveMine(actor.sub, id, body);
  }
}

type Request = {
  platformContext: PlatformContext;
  user?: { authMode?: string };
};

/** Server-to-server: the integrator (Rastrewin) reads the pixels that apply to a visit or sale. */
@Controller('platforms/:tag')
@ApiTags('Plataformas')
@UseGuards(PlatformAuthGuard)
export class PlatformPixelsController {
  constructor(private readonly service: PixelService) {}

  @Get('pixels')
  @SetMetadata('platform-operation', 'pixels:read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Pixels Meta ativos que valem para uma visita ou venda',
  })
  async pixels(
    @Req() req: Request,
    @Query('aff') aff?: string,
    @Query('offer') offer?: string,
  ) {
    // The token leaves decrypted here: only the integration credential, never a browser session.
    if (
      (req.user && req.user.authMode !== 'integration') ||
      req.platformContext.delivery
    )
      throw new ForbiddenException(
        'Pixels exigem o token de integração da plataforma',
      );
    return {
      data: await this.service.applicable(
        req.platformContext.id,
        typeof aff === 'string' ? aff : undefined,
        typeof offer === 'string' ? offer : undefined,
      ),
    };
  }
}
