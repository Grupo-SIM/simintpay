import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import {
  CartRecoveryAdminController,
  CartRecoverySellerController,
} from './cart-recovery.controller';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';
import { CheckoutCartService } from './checkout-cart.service';
import { CartRecoveryPublicController } from './checkout-cart.controller';

@Module({
  imports: [PrismaModule],
  controllers: [
    CartRecoveryAdminController,
    CartRecoverySellerController,
    CartRecoveryPublicController,
  ],
  providers: [CartRecoverySettingsService, CheckoutCartService],
  exports: [CartRecoverySettingsService, CheckoutCartService],
})
export class CartRecoveryModule {}
