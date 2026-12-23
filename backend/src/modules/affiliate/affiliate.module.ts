import { Module } from '@nestjs/common';
import { CoproductionSessionGuard } from '../coproduction/coproduction-session.guard';
import { CoproductionService } from '../coproduction/coproduction.service';
import { PlatformAuthGuard } from '../platform-core/platform-auth.guard';
import { PlatformCoreModule } from '../platform-core/platform-core.module';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import { AffiliateController } from './affiliate.controller';
import { AffiliateService } from './affiliate.service';
import { PlatformAffiliatesController } from './platform-affiliates.controller';
import { MarginAffiliateController } from './margin-affiliate.controller';
import { MarginAffiliateService } from './margin-affiliate.service';

@Module({
  imports: [PlatformCoreModule],
  controllers: [
    AffiliateController,
    MarginAffiliateController,
    PlatformAffiliatesController,
  ],
  providers: [
    AffiliateService,
    MarginAffiliateService,
    CoproductionService,
    JwtAuthGuard,
    CoproductionSessionGuard,
    PlatformAuthGuard,
  ],
  exports: [AffiliateService],
})
export class AffiliateModule {}
