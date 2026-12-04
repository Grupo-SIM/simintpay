import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  Req,
  SetMetadata,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  ReplacePlatformSaleCostsDto,
  fromReais,
  toReais,
} from '../sale-costs/sale-costs.dto';
import {
  activeOfferCosts,
  loadSaleCosts,
  replaceOfferCosts,
  replaceTransactionCosts,
} from '../sale-costs/sale-costs';
import { PlatformAuthGuard } from './platform-auth.guard';
import type { PlatformContext } from './platform-context.service';
import { whereTransactionPlatform } from './transaction-platform';

type Request = { platformContext: PlatformContext };

/** Real costs of the platform's sales (e.g. resold domains and servers), used for its net profit. */
@Controller('platforms/:tag')
@ApiTags('Plataformas')
@UseGuards(PlatformAuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class PlatformCostsController {
  constructor(private readonly prisma: PrismaService) {}

  private async transaction(c: PlatformContext, id: string) {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id, ...whereTransactionPlatform(c.tag) },
    });
    if (!transaction)
      throw new NotFoundException('Transação não encontrada nesta plataforma');
    return transaction;
  }

  private async offer(c: PlatformContext, id: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { id, ownerUserId: c.ownerUserId, platformTag: c.tag },
      select: { id: true },
    });
    if (!offer)
      throw new NotFoundException('Oferta não encontrada nesta plataforma');
  }

  @Get('transactions/:id/costs')
  @SetMetadata('platform-operation', 'costs:read')
  @ApiOperation({
    summary:
      'Custos e lucro líquido de uma venda (custos da oferta + informados)',
  })
  async transactionCosts(@Req() req: Request, @Param('id') id: string) {
    const transaction = await this.transaction(req.platformContext, id);
    const summary = (await loadSaleCosts(this.prisma, [transaction])).get(id)!;
    return {
      costs: summary.costs.map((cost) => ({
        ...toReais([cost])[0],
        source: cost.source,
      })),
      totalCosts: summary.costsCents / 100,
      netProfit:
        summary.netProfitCents == null ? null : summary.netProfitCents / 100,
    };
  }

  @Put('transactions/:id/costs')
  @SetMetadata('platform-operation', 'costs:write')
  @ApiOperation({
    summary:
      'Substituir os custos reais informados para uma venda (corpo é o conjunto completo; nome igual a um custo da oferta o substitui)',
  })
  async replaceTransactionCosts(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: ReplacePlatformSaleCostsDto,
  ) {
    await this.transaction(req.platformContext, id);
    await replaceTransactionCosts(this.prisma, id, fromReais(body.costs));
    return this.transactionCosts(req, id);
  }

  @Get('links/:id/costs')
  @SetMetadata('platform-operation', 'costs:read')
  @ApiOperation({ summary: 'Custos por venda de uma oferta/link' })
  async offerCosts(@Req() req: Request, @Param('id') id: string) {
    await this.offer(req.platformContext, id);
    return { costs: toReais(await activeOfferCosts(this.prisma, id)) };
  }

  @Put('links/:id/costs')
  @SetMetadata('platform-operation', 'costs:write')
  @ApiOperation({
    summary:
      'Substituir os custos por venda de uma oferta/link (vale para vendas criadas a partir de agora)',
  })
  async replaceOfferCosts(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: ReplacePlatformSaleCostsDto,
  ) {
    await this.offer(req.platformContext, id);
    return {
      costs: toReais(
        await replaceOfferCosts(this.prisma, id, fromReais(body.costs)),
      ),
    };
  }
}
