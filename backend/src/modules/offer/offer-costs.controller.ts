import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { CurrentUser } from '../../infrastructure/security/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import { ReplaceOfferCostsDto } from '../sale-costs/sale-costs.dto';
import { activeOfferCosts, replaceOfferCosts } from '../sale-costs/sale-costs';

/** Named costs of each sale of an offer (titular; admin sees all). */
@Controller('ofertas')
@ApiTags('Ofertas')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class OfferCostsController {
  constructor(private readonly prisma: PrismaService) {}

  private async owned(user: JwtPayload | undefined, id: string) {
    const offer = await this.prisma.offer.findUnique({
      where: { id },
      select: { ownerUserId: true },
    });
    if (
      !offer ||
      (user?.role !== 'ADMIN' && offer.ownerUserId !== (user?.sub ?? ''))
    )
      throw new NotFoundException('Oferta não encontrada');
  }

  @Get(':id/custos')
  @ApiOperation({ summary: 'Custos por venda da oferta' })
  async list(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    await this.owned(user, id);
    return { costs: await activeOfferCosts(this.prisma, id) };
  }

  @Put(':id/custos')
  @ApiOperation({
    summary:
      'Substituir os custos por venda da oferta (vale para vendas criadas a partir de agora)',
  })
  async replace(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
    @Body() dto: ReplaceOfferCostsDto,
  ) {
    await this.owned(user, id);
    return { costs: await replaceOfferCosts(this.prisma, id, dto.costs) };
  }
}
