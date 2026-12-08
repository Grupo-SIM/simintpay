import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { LegacyInternalAuthGuard } from '../../modules/platform-core/legacy-internal-auth.guard';
import {
  AtlasEnsureAffiliateDto,
  AtlasWalletCreditDto,
} from '../../modules/atlas/dtos/atlas-affiliate.dto';
import { AtlasAffiliateService } from '../../modules/atlas/services/atlas-affiliate.service';

/** Atlas affiliates live in SimIntPay (own wallet, native commission); Atlas is only the front end. */
@Controller('internal/atlas/finance')
@SetMetadata('legacy-platform-tag', 'ATLAS')
@UseGuards(LegacyInternalAuthGuard)
export class InternalAtlasAffiliateController {
  constructor(private readonly affiliates: AtlasAffiliateService) {}

  @Put('affiliates')
  ensureAffiliate(@Body() body: AtlasEnsureAffiliateDto) {
    return this.affiliates.ensureAffiliate(body);
  }

  @Get('affiliate/receipts')
  receipts(
    @Query('cpf') cpf?: string,
    @Query('email') email?: string,
    @Query('userId') userId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.affiliates.receipts({
      cpf,
      email,
      userId,
      page,
      limit,
      startDate,
      endDate,
    });
  }

  @Post('wallet-credit')
  creditWallet(@Body() body: AtlasWalletCreditDto) {
    return this.affiliates.creditWallet(body);
  }
}
