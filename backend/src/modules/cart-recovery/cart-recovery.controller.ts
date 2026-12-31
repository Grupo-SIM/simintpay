import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Put,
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
  UpdateSellerRecoveryDto,
} from './cart-recovery.dto';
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
  constructor(private readonly settings: CartRecoverySettingsService) {}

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
}
