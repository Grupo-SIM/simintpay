import { Module } from '@nestjs/common';
import { CoproductionSessionGuard } from '../coproduction/coproduction-session.guard';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import { PlatformAuthGuard } from '../platform-core/platform-auth.guard';
import { PlatformCoreModule } from '../platform-core/platform-core.module';
import { PixelController, PlatformPixelsController } from './pixel.controller';
import { CheckoutTrackingController } from './checkout-tracking.controller';
import { CheckoutTrackingService } from './checkout-tracking.service';
import { PixelEventWorker } from './pixel-event.worker';
import { PixelService } from './pixel.service';

@Module({
  imports: [PlatformCoreModule],
  controllers: [
    PixelController,
    PlatformPixelsController,
    CheckoutTrackingController,
  ],
  providers: [
    PixelService,
    CheckoutTrackingService,
    PixelEventWorker,
    JwtAuthGuard,
    CoproductionSessionGuard,
    PlatformAuthGuard,
  ],
  exports: [PixelService, CheckoutTrackingService],
})
export class PixelModule {}
