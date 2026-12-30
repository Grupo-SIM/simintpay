import { EbookReceiptOutboxService } from './ebook-receipt-outbox.service';
import { CanonicalCardsController } from './canonical-cards.controller';
import { CanonicalCardsService } from './canonical-cards.service';
import { ReportSessionGuard } from './report-session.guard';
import { PlatformLinksController } from './platform-links.controller';
import { PlatformMachineController } from './platform-machine.controller';
import { PlatformMachineService } from './platform-machine.service';
import { PlatformCostsController } from './platform-costs.controller';
import { PlatformSalesEventsController } from './platform-sales-events.controller';
import { PlatformSalesEventsService } from './platform-sales-events.service';
import { PlatformReportProjectionsController } from './platform-report-projections.controller';
import { PlatformSubscriptionCapabilitiesController } from './platform-subscription-capabilities.controller';
import { PlatformSubscriptionCapabilitiesService } from './platform-subscription-capabilities.service';
import { PlatformVoucherCapabilitiesController } from './platform-voucher-capabilities.controller';
import { PlatformVoucherCapabilitiesService } from './platform-voucher-capabilities.service';
import { PlatformCorporateController } from './platform-corporate.controller';
import { PlatformCartsController } from './platform-carts.controller';
import { PlatformCatalogController } from './platform-catalog.controller';
import { PlatformMerchantsController } from './platform-merchants.controller';
import { PlatformMerchantsService } from './platform-merchants.service';
import { WebhookModule } from '../../presentation/webhook.module';
import { PlatformWebhookController } from './platform-webhook.controller';
import { PlatformAffiliatesController } from '../affiliate/platform-affiliates.controller';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import { ApiDomModule } from '../../infrastructure/http/api-dom.module';
import { AuthModule } from '../../presentation/auth.module';
import { CheckoutModule } from '../../presentation/checkout.module';
import { PlatformContextService } from './platform-context.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import { PlatformOperationsController } from './platform-operations.controller';
import { PlatformSyncService } from './platform-sync.service';
import { PlatformPaymentsService } from '../unified-platform/payments/platform-payments.service';
import { PaymentAttemptsService } from '../unified-platform/payments/payment-attempts.service';
import { PlatformEventsModule } from './platform-events.module';

@Module({
  imports: [
    WebhookModule,
    PrismaModule,
    ApiDomModule,
    AuthModule,
    CheckoutModule,
    PlatformEventsModule,
  ],
  controllers: [
    CanonicalCardsController,
    PlatformLinksController,
    PlatformCostsController,
    PlatformMachineController,
    PlatformSalesEventsController,
    PlatformReportProjectionsController,
    PlatformSubscriptionCapabilitiesController,
    PlatformVoucherCapabilitiesController,
    PlatformCorporateController,
    PlatformOperationsController,
    PlatformWebhookController,
    PlatformMerchantsController,
    PlatformCatalogController,
    PlatformCartsController,
    PlatformAffiliatesController,
  ],
  providers: [
    EbookReceiptOutboxService,
    CanonicalCardsService,
    ReportSessionGuard,
    PlatformSalesEventsService,
    PlatformSubscriptionCapabilitiesService,
    PlatformVoucherCapabilitiesService,
    PlatformContextService,
    PlatformAuthGuard,
    PlatformSyncService,
    PaymentAttemptsService,
    PlatformPaymentsService,
    PlatformMerchantsService,
    PlatformMachineService,
  ],
  exports: [
    PlatformSalesEventsService,
    PlatformContextService,
    PlatformPaymentsService,
    PlatformSyncService,
  ],
})
export class PlatformCoreModule {}
