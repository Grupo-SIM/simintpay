import { Module } from '@nestjs/common';
import { CoproductionSessionGuard } from '../coproduction/coproduction-session.guard';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import { PlatformAuthGuard } from '../platform-core/platform-auth.guard';
import { PlatformCoreModule } from '../platform-core/platform-core.module';
import { PixelController, PlatformPixelsController } from './pixel.controller';
import { PixelService } from './pixel.service';

@Module({
  imports: [PlatformCoreModule],
  controllers: [PixelController, PlatformPixelsController],
  providers: [
    PixelService,
    JwtAuthGuard,
    CoproductionSessionGuard,
    PlatformAuthGuard,
  ],
})
export class PixelModule {}
