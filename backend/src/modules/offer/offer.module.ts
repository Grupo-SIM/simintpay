import { Module } from '@nestjs/common';
import { USER_REPOSITORY } from '../../core/repositories/user.repository.interface';
import { PrismaUserRepository } from '../../infrastructure/database/repositories/prisma-user.repository';
import { ApiDomModule } from '../../infrastructure/http/api-dom.module';
import { BillingCoreModule } from '../billing-core/billing-core.module';
import { EmailService } from '../../infrastructure/email/email.service';
import {
  OfferFulfillmentService,
  PrismaFulfillmentMarkers,
} from './offer-fulfillment.service';
import {
  OFFER_SALES_EVENT_OUTBOX,
  PrismaOfferSalesEventOutbox,
} from './offer-sales-event-outbox';
import { OfferLegacyWebhookCron } from './offer-legacy-webhook.cron';
import { OfferLegacyWebhookSender } from './offer-legacy-webhook.sender';
import { DeliveryDownloadController } from './delivery-download.controller';
import { OfferCheckoutService } from './offer-checkout.service';
import { OfferRenewalService } from './offer-renewal.service';
import { OfferSubscribeService } from './offer-subscribe.service';
import { OfferAssetsController } from './offer-assets.controller';
import { OfferAssetsService } from './offer-assets.service';
import { OfferController } from './offer.controller';
import { CartRecoveryModule } from '../cart-recovery/cart-recovery.module';
import { OfferCostsController } from './offer-costs.controller';
import {
  PaymentLinksCompatController,
  SubscriptionLinksCompatController,
} from './legacy-links.compat.controller';
import { LegacyLinksCompatService } from './legacy-links.compat.service';
import { OfferService } from './offer.service';
import {
  ProductController,
  ProductPublicController,
} from './product.controller';
import { ProductService } from './product.service';
import { OfferSubscribersController } from './offer-subscribers.controller';
import { PagatgNotifier } from '../offer-access/pagatg-notifier';
import { OfferSubscribersService } from './offer-subscribers.service';

import { PixelModule } from '../pixel/pixel.module';

@Module({
  imports: [ApiDomModule, BillingCoreModule, PixelModule, CartRecoveryModule],
  controllers: [
    DeliveryDownloadController,
    OfferSubscribersController,
    OfferController,
    OfferAssetsController,
    ProductController,
    ProductPublicController,
    OfferCostsController,
    PaymentLinksCompatController,
    SubscriptionLinksCompatController,
  ],
  providers: [
    OfferService,
    OfferSubscribersService,
    PagatgNotifier,
    OfferAssetsService,
    ProductService,
    LegacyLinksCompatService,
    OfferCheckoutService,
    EmailService,
    PrismaFulfillmentMarkers,
    {
      provide: OFFER_SALES_EVENT_OUTBOX,
      useClass: PrismaOfferSalesEventOutbox,
    },
    OfferLegacyWebhookSender,
    OfferFulfillmentService,
    OfferLegacyWebhookCron,
    OfferSubscribeService,
    OfferRenewalService,
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
  ],
  exports: [
    OfferService,
    ProductService,
    OfferCheckoutService,
    OfferSubscribeService,
    OfferRenewalService,
  ],
})
export class OfferModule {}
