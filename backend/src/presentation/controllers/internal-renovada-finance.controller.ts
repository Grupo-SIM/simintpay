import { LegacyInternalAuthGuard } from '../../modules/platform-core/legacy-internal-auth.guard';
import { SetMetadata, UseGuards } from '@nestjs/common';
import { Controller, Get } from '@nestjs/common';
import {
  resolveWithdrawalFixedFee,
  getPlatformTaxaEffective,
} from '../../modules/platform-taxas/platform-taxas.store';
import { PLATFORM_TAXA_DEFAULTS } from '../../modules/platform-taxas/platform-taxas.keys';

@Controller('internal/renovada/finance')
@SetMetadata('legacy-platform-tag', 'RENOVADA')
@UseGuards(LegacyInternalAuthGuard)
export class InternalRenovadaFinanceController {
  @Get('fees')
  fees() {
    return {
      taxaFixa: resolveWithdrawalFixedFee('RENOVADA'),
      taxaPercent: getPlatformTaxaEffective(
        'RENOVADA',
        'TAXA_SAQUE_PERCENT',
        PLATFORM_TAXA_DEFAULTS.TAXA_SAQUE_PERCENT,
      ),
      saqueMin: getPlatformTaxaEffective(
        'RENOVADA',
        'SAQUE_MIN',
        PLATFORM_TAXA_DEFAULTS.SAQUE_MIN,
      ),
    };
  }
}
