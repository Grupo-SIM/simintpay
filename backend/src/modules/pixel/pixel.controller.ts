import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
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
import { CheckoutTrackingService } from './checkout-tracking.service';
import { PixelService } from './pixel.service';
import { parseRemovalVersion, selfRoles, type SelfRole } from './pixel';

/**
 * Meta pixels of a platform and an offer (owner/admin), each affiliate's/coproducer's own and, for the owner/admin, the pixel of each listed person of the level. Session only: integration tokens never
 * configure them. The path avoids "pixel", "afiliado" and "affiliate" on purpose (ad blockers such as
 * EasyList/EasyPrivacy block them with `net::ERR_BLOCKED_BY_CLIENT`); `rastreio` sits under `comissoes`.
 */
@Controller('comissoes/rastreio')
@UseGuards(JwtAuthGuard, CoproductionSessionGuard)
export class PixelController {
  constructor(
    private readonly service: PixelService,
    private readonly tracking: CheckoutTrackingService,
  ) {}

  /** Checkout tracking of the platform (events and consent mode; it is always on). */
  @Get('plataformas/:platformId/checkout')
  @Header('Cache-Control', 'no-store')
  getCheckout(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
  ) {
    return this.tracking.getConfig(actor.sub, id);
  }

  @Put('plataformas/:platformId/checkout')
  @Header('Cache-Control', 'no-store')
  saveCheckout(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Body() body: unknown,
  ) {
    return this.tracking.saveConfig(actor.sub, id, body);
  }

  /** Latest events and their delivery state; never the payload. */
  @Get('plataformas/:platformId/checkout/entregas')
  @Header('Cache-Control', 'no-store')
  checkoutDeliveries(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
  ) {
    return this.tracking.deliveries(actor.sub, id);
  }

  @Get('ofertas/:id/checkout/entregas')
  @Header('Cache-Control', 'no-store')
  offerDeliveries(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.tracking.offerDeliveries(actor.sub, id);
  }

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

  @Delete('plataformas/:platformId')
  @Header('Cache-Control', 'no-store')
  removePlatform(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Query('version') version?: string,
  ) {
    return this.service.removePlatform(
      actor.sub,
      id,
      parseRemovalVersion(version),
    );
  }

  @Delete('ofertas/:id')
  @Header('Cache-Control', 'no-store')
  removeOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Query('version') version?: string,
  ) {
    return this.service.removeOffer(
      actor.sub,
      id,
      parseRemovalVersion(version),
    );
  }

  @Post('plataformas/:platformId/teste')
  @Header('Cache-Control', 'no-store')
  testPlatform(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Body() body: unknown,
  ) {
    return this.service.testPlatform(actor.sub, id, body);
  }

  @Post('ofertas/:id/teste')
  @Header('Cache-Control', 'no-store')
  testOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.testOffer(actor.sub, id, body);
  }

  @Post('plataformas/:platformId/pessoas/:ref/:papel/teste')
  @Header('Cache-Control', 'no-store')
  testPlatformPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.testPerson(
      actor.sub,
      { platformId: id },
      selfRole(papel),
      ref,
      body,
    );
  }

  @Post('ofertas/:id/pessoas/:ref/:papel/teste')
  @Header('Cache-Control', 'no-store')
  testOfferPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.testPerson(
      actor.sub,
      { offerId: id },
      selfRole(papel),
      ref,
      body,
    );
  }

  @Post('meus/ofertas/:offerId/:papel/teste')
  @Header('Cache-Control', 'no-store')
  testMineOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('offerId') offerId: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.testMine(actor.sub, selfRole(papel), { offerId }, body);
  }

  @Post('meus/:platformId/:papel/teste')
  @Header('Cache-Control', 'no-store')
  testMine(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.testMine(
      actor.sub,
      selfRole(papel),
      { platformId: id },
      body,
    );
  }

  // People of a level (owner/admin manage the pixel of each listed affiliate/coproducer). `ref` is the
  // opaque person reference (see `personRef`); `papel` is `indicacao` or `parceria`.
  @Get('plataformas/:platformId/pessoas')
  @Header('Cache-Control', 'no-store')
  listPlatformPeople(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
  ) {
    return this.service.listPeople(actor.sub, { platformId: id });
  }

  @Get('ofertas/:id/pessoas')
  @Header('Cache-Control', 'no-store')
  listOfferPeople(@CurrentUser() actor: JwtPayload, @Param('id') id: string) {
    return this.service.listPeople(actor.sub, { offerId: id });
  }

  @Get('plataformas/:platformId/pessoas/:ref/:papel')
  @Header('Cache-Control', 'no-store')
  getPlatformPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
  ) {
    return this.service.getPerson(
      actor.sub,
      { platformId: id },
      selfRole(papel),
      ref,
    );
  }

  @Put('plataformas/:platformId/pessoas/:ref/:papel')
  @Header('Cache-Control', 'no-store')
  savePlatformPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.savePerson(
      actor.sub,
      { platformId: id },
      selfRole(papel),
      ref,
      body,
    );
  }

  @Delete('plataformas/:platformId/pessoas/:ref/:papel')
  @Header('Cache-Control', 'no-store')
  removePlatformPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
    @Query('version') version?: string,
  ) {
    return this.service.removePerson(
      actor.sub,
      { platformId: id },
      selfRole(papel),
      ref,
      parseRemovalVersion(version),
    );
  }

  @Get('ofertas/:id/pessoas/:ref/:papel')
  @Header('Cache-Control', 'no-store')
  getOfferPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
  ) {
    return this.service.getPerson(
      actor.sub,
      { offerId: id },
      selfRole(papel),
      ref,
    );
  }

  @Put('ofertas/:id/pessoas/:ref/:papel')
  @Header('Cache-Control', 'no-store')
  saveOfferPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.savePerson(
      actor.sub,
      { offerId: id },
      selfRole(papel),
      ref,
      body,
    );
  }

  @Delete('ofertas/:id/pessoas/:ref/:papel')
  @Header('Cache-Control', 'no-store')
  removeOfferPerson(
    @CurrentUser() actor: JwtPayload,
    @Param('id') id: string,
    @Param('ref') ref: string,
    @Param('papel') papel: string,
    @Query('version') version?: string,
  ) {
    return this.service.removePerson(
      actor.sub,
      { offerId: id },
      selfRole(papel),
      ref,
      parseRemovalVersion(version),
    );
  }

  /** Platforms where the actor is affiliate and/or coproducer, each role with the actor's own pixel. */
  @Get('meus')
  @Header('Cache-Control', 'no-store')
  mine(@CurrentUser() actor: JwtPayload) {
    return this.service.mine(actor.sub);
  }

  // Declared before `meus/:platformId`: the literal `ofertas` segment must win.
  /** Offers where the actor is on the offer's own list or agreement (id, name and roles only). */
  @Get('meus/ofertas')
  @Header('Cache-Control', 'no-store')
  mineOffers(@CurrentUser() actor: JwtPayload) {
    return this.service.mineOffers(actor.sub);
  }

  @Get('meus/ofertas/:offerId')
  @Header('Cache-Control', 'no-store')
  mineOnOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('offerId') offerId: string,
  ) {
    return this.service.mineOnOffer(actor.sub, offerId);
  }

  @Get('meus/ofertas/:offerId/:papel')
  @Header('Cache-Control', 'no-store')
  getMineOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('offerId') offerId: string,
    @Param('papel') papel: string,
  ) {
    return this.service.getMine(actor.sub, selfRole(papel), { offerId });
  }

  @Put('meus/ofertas/:offerId/:papel')
  @Header('Cache-Control', 'no-store')
  saveMineOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('offerId') offerId: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.saveMine(actor.sub, selfRole(papel), { offerId }, body);
  }

  @Delete('meus/ofertas/:offerId/:papel')
  @Header('Cache-Control', 'no-store')
  removeMineOffer(
    @CurrentUser() actor: JwtPayload,
    @Param('offerId') offerId: string,
    @Param('papel') papel: string,
    @Query('version') version?: string,
  ) {
    return this.service.removeMine(
      actor.sub,
      selfRole(papel),
      { offerId },
      parseRemovalVersion(version),
    );
  }

  @Get('meus/:platformId')
  @Header('Cache-Control', 'no-store')
  mineOn(@CurrentUser() actor: JwtPayload, @Param('platformId') id: string) {
    return this.service.mineOn(actor.sub, id);
  }

  @Get('meus/:platformId/:papel')
  @Header('Cache-Control', 'no-store')
  getMine(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('papel') papel: string,
  ) {
    return this.service.getMine(actor.sub, selfRole(papel), { platformId: id });
  }

  @Put('meus/:platformId/:papel')
  @Header('Cache-Control', 'no-store')
  saveMine(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('papel') papel: string,
    @Body() body: unknown,
  ) {
    return this.service.saveMine(
      actor.sub,
      selfRole(papel),
      { platformId: id },
      body,
    );
  }

  @Delete('meus/:platformId/:papel')
  @Header('Cache-Control', 'no-store')
  removeMine(
    @CurrentUser() actor: JwtPayload,
    @Param('platformId') id: string,
    @Param('papel') papel: string,
    @Query('version') version?: string,
  ) {
    return this.service.removeMine(
      actor.sub,
      selfRole(papel),
      { platformId: id },
      parseRemovalVersion(version),
    );
  }
}

/** `indicacao` (affiliate) or `parceria` (coproducer): neutral segments, never "afiliado"/"pixel". */
function selfRole(papel: string): SelfRole {
  const role = Object.hasOwn(selfRoles, papel)
    ? selfRoles[papel as keyof typeof selfRoles]
    : undefined;
  if (!role) throw new NotFoundException('Papel não encontrado');
  return role;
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
  constructor(
    private readonly service: PixelService,
    private readonly tracking: CheckoutTrackingService,
  ) {}

  private requireIntegrationToken(req: Request, message: string) {
    if (
      (req.user && req.user.authMode !== 'integration') ||
      req.platformContext.delivery
    )
      throw new ForbiddenException(message);
  }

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
    this.requireIntegrationToken(
      req,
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

  /** Delivery result of the checkout events of up to 100 sales (server-to-server, for the integrator). */
  @Get('pixel-events')
  @SetMetadata('platform-operation', 'pixels:read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Resultado dos envios de eventos do checkout à Meta por pedido',
  })
  pixelEvents(
    @Req() req: Request,
    @Query('orderId') orderId?: string | string[],
  ) {
    this.requireIntegrationToken(
      req,
      'Eventos de pixel exigem o token de integração da plataforma',
    );
    return this.tracking.deliveriesByOrder(req.platformContext.id, orderId);
  }

  /** LGPD erasure: wipes the checkout context (IP/UA) and cancels queued events of the subject's sales. */
  @Post('checkout-tracking/erase')
  @SetMetadata('platform-operation', 'pixels:read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary:
      'Exclusão LGPD do contexto de rastreio do checkout (IP/UA) e eventos pendentes',
  })
  eraseCheckoutTracking(
    @Req() req: Request,
    @Body() body: { email?: string; phone?: string | null },
  ) {
    this.requireIntegrationToken(
      req,
      'Exclusão de rastreio exige o token de integração da plataforma',
    );
    const email =
      typeof body?.email === 'string'
        ? body.email.trim() || undefined
        : undefined;
    const phone =
      typeof body?.phone === 'string'
        ? body.phone.trim() || undefined
        : undefined;
    return this.tracking.eraseCheckoutTracking(
      req.platformContext.id,
      email,
      phone,
    );
  }
}
