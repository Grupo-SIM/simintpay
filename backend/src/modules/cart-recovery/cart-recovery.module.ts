import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import {
  CartRecoveryAdminController,
  CartRecoverySellerController,
} from './cart-recovery.controller';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';

@Module({
  imports: [PrismaModule],
  controllers: [CartRecoveryAdminController, CartRecoverySellerController],
  providers: [CartRecoverySettingsService],
  exports: [CartRecoverySettingsService],
})
export class CartRecoveryModule {}
