import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { BosqueEventsService } from './events/bosque-events.service';
import { BosqueSyncService } from './services/bosque-sync.service';
import { BosqueWebhookService } from './services/bosque-webhook.service';
import { BosqueWebhookController } from './controllers/bosque-webhook.controller';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import { CheckoutModule } from '../../presentation/checkout.module';
@Module({
  // CheckoutModule: CheckoutEventsService (SSE) — o webhook do Bosque emite a
  // confirmação em tempo real para o app (checkout/pix/:paymentId/sse).
  imports: [PrismaModule, HttpModule, CheckoutModule],
  controllers: [BosqueWebhookController],
  providers: [BosqueEventsService, BosqueSyncService, BosqueWebhookService],
  exports: [BosqueEventsService, BosqueSyncService],
})
export class BosqueModule {}
