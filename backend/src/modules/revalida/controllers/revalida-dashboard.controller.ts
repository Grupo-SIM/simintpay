import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../infrastructure/security/guards/jwt-auth.guard';
import { RolesGuard } from '../../../infrastructure/security/guards/roles.guard';
import { Roles } from '../../../infrastructure/security/decorators/roles.decorator';
import { Role } from '@prisma/client';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { RevalidaDashboardService } from '../services/revalida-dashboard.service';

@ApiTags('Revalida Dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('dashboard/revalida')
export class RevalidaDashboardController {
  constructor(private readonly dashboardService: RevalidaDashboardService) {}

  @Get('sales')
  @ApiOperation({ summary: '[REVALIDA] Listar vendas (paginado)' })
  async getSales(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.dashboardService.getSales(
      Number(page ?? 1),
      Number(limit ?? 10),
    );
  }

  @Get('withdrawals')
  @ApiOperation({ summary: '[REVALIDA] Listar saques (paginado)' })
  async getWithdrawals(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.dashboardService.getWithdrawals(
      Number(page ?? 1),
      Number(limit ?? 10),
    );
  }
}
