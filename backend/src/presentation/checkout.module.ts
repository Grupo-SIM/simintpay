import { LegacyInternalAuthGuard } from '../modules/platform-core/legacy-internal-auth.guard';
import { PlatformFinanceService } from '../modules/unified-platform/finance/platform-finance.service';
import { InternalAreaflixFinanceService } from '../modules/unified-platform/finance/legacy-areaflix-finance.service';
import { InternalAtlasFinanceService } from '../modules/unified-platform/finance/legacy-atlas-finance.service';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AffiliateModule } from '../modules/affiliate/affiliate.module';
import { AtlasAffiliateService } from '../modules/atlas/services/atlas-affiliate.service';
import { EmailService } from '../infrastructure/email/email.service';
import { InternalAtlasAffiliateController } from './controllers/internal-atlas-affiliate.controller';
import { CheckoutController } from './controllers/checkout.controller';
import { InternalRenovadaFinanceController } from './controllers/internal-renovada-finance.controller';
import { InternalAtlasFinanceController } from './controllers/internal-atlas-finance.controller';
import { InternalAreaflixFinanceController } from './controllers/internal-areaflix-finance.controller';
import { ApiDomModule } from '../infrastructure/http/api-dom.module';
import { VoucherModule } from './voucher.module';
import { CheckoutEventsService } from '../application/services/checkout-events.service';

@Module({
  imports: [
    ApiDomModule,
    VoucherModule,
    AffiliateModule,
    JwtModule.register({}),
  ],
  controllers: [
    CheckoutController,
    InternalRenovadaFinanceController,
    InternalAtlasFinanceController,
    InternalAtlasAffiliateController,
    InternalAreaflixFinanceController,
  ],
  providers: [
    LegacyInternalAuthGuard,
    CheckoutEventsService,
    PlatformFinanceService,
    EmailService,
    AtlasAffiliateService,
    InternalAtlasFinanceService,
    InternalAreaflixFinanceService,
  ],
  exports: [
    CheckoutEventsService,
    PlatformFinanceService,
    InternalAtlasFinanceService,
    InternalAreaflixFinanceService,
  ],
})
export class CheckoutModule {}
