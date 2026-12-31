import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../infrastructure/security/decorators/current-user.decorator';
import { Roles } from '../../infrastructure/security/decorators/roles.decorator';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import { RolesGuard } from '../../infrastructure/security/guards/roles.guard';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import {
  UpdateCartRecoveryChannelDto,
  UpdateCartRecoverySettingsDto,
  ListRecoveryCartsQueryDto,
  UpdateSellerRecoveryDto,
} from './cart-recovery.dto';
import { CartRecoveryPanelService } from './cart-recovery.panel.service';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';

@Controller('admin/cart-recovery')
@ApiTags('Admin - Recuperação de carrinho')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@ApiBearerAuth()
export class CartRecoveryAdminController {
  constructor(private readonly settings: CartRecoverySettingsService) {}

  @Get('settings/:scope')
  @ApiOperation({
    summary:
      'Configuração efetiva da recuperação (GLOBAL ou tag da plataforma)',
  })
  getSettings(@Param('scope') scope: string) {
    return this.settings.getAdminSettings(scope);
  }

  @Patch('settings/:scope')
  @ApiOperation({
    summary:
      'Atualiza a recuperação; null limpa o override e herda do escopo mais geral',
  })
  updateSettings(
    @Param('scope') scope: string,
    @Body() dto: UpdateCartRecoverySettingsDto,
  ) {
    return this.settings.updateAdminSettings(scope, dto);
  }

  @Get('channel')
  @ApiOperation({ summary: 'Número de WhatsApp que envia as mensagens' })
  getChannel() {
    return this.settings.getChannel();
  }

  @Put('channel')
  @ApiOperation({
    summary: 'Configura o número de WhatsApp (sessão WAHA) das mensagens',
  })
  updateChannel(
    @CurrentUser() user: JwtPayload | undefined,
    @Body() dto: UpdateCartRecoveryChannelDto,
  ) {
    return this.settings.updateChannel(user?.sub ?? '', dto);
  }
}

@Controller('cart-recovery')
@ApiTags('Recuperação de carrinho')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CartRecoverySellerController {
  constructor(
    private readonly settings: CartRecoverySettingsService,
    private readonly panel: CartRecoveryPanelService,
  ) {}

  private actor(user: JwtPayload | undefined) {
    return { userId: user?.sub ?? '', isAdmin: user?.role === 'ADMIN' };
  }

  @Get('settings')
  @ApiOperation({
    summary: 'Liga/desliga do vendedor e estado efetivo por plataforma',
  })
  getSettings(@CurrentUser() user: JwtPayload | undefined) {
    return this.settings.getSellerSettings(user?.sub ?? '');
  }

  @Patch('settings')
  @ApiOperation({
    summary:
      'O vendedor liga ou desliga a recuperação para todas as ofertas ou por plataforma',
  })
  updateSettings(
    @CurrentUser() user: JwtPayload | undefined,
    @Body() dto: UpdateSellerRecoveryDto,
  ) {
    return this.settings.updateSellerSettings(user?.sub ?? '', dto);
  }

  @Get('carts')
  @ApiOperation({ summary: 'Painel de carrinhos: lista com filtros' })
  listCarts(
    @CurrentUser() user: JwtPayload | undefined,
    @Query() query: ListRecoveryCartsQueryDto,
  ) {
    return this.panel.list(this.actor(user), query);
  }

  @Get('report')
  @ApiOperation({ summary: 'Relatório da recuperação de carrinho' })
  report(
    @CurrentUser() user: JwtPayload | undefined,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.panel.report(this.actor(user), { from, to });
  }

  @Get('carts/:id')
  @ApiOperation({ summary: 'Detalhe de um carrinho e histórico de mensagens' })
  cartDetail(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.panel.detail(this.actor(user), id);
  }

  @Post('carts/:id/contact')
  @ApiOperation({
    summary: 'Abre wa.me com texto pronto (contato manual, sem coparticipação)',
  })
  contactCart(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.panel.contact(this.actor(user), id);
  }

  @Post('carts/:id/takeover')
  @ApiOperation({ summary: 'Assume a conversa (pausa a automação)' })
  takeoverCart(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.panel.takeover(this.actor(user), id);
  }

  @Post('carts/:id/close')
  @ApiOperation({ summary: 'Encerra a sequência do carrinho' })
  closeCart(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.panel.close(this.actor(user), id);
  }
}
