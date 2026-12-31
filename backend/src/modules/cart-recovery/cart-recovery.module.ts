import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import {
  CartRecoveryAdminController,
  CartRecoverySellerController,
} from './cart-recovery.controller';
import { CartRecoverySettingsService } from './cart-recovery-settings.service';
import { CheckoutCartService } from './checkout-cart.service';
import { CartRecoveryPublicController } from './checkout-cart.controller';
import { RecoveryWorker } from './cart-recovery.worker';
import { WhatsAppMessenger } from './whatsapp.messenger';
import { FixedTextSalesAgent } from './sales-agent';
import { WhatsAppWebhookService } from './whatsapp-webhook.service';
import { WahaWebhookController } from './whatsapp-webhook.controller';
import { CartRecoveryPanelService } from './cart-recovery.panel.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    CartRecoveryAdminController,
    CartRecoverySellerController,
    CartRecoveryPublicController,
    WahaWebhookController,
  ],
  providers: [
    CartRecoverySettingsService,
    CheckoutCartService,
    CartRecoveryPanelService,
    RecoveryWorker,
    WhatsAppMessenger,
    FixedTextSalesAgent,
    WhatsAppWebhookService,
  ],
  exports: [
    CartRecoverySettingsService,
    CheckoutCartService,
    RecoveryWorker,
    WhatsAppMessenger,
  ],
})
export class CartRecoveryModule {}
