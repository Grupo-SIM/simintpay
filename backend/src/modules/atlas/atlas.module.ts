import { Module } from '@nestjs/common';
import { ApiDomModule } from '../../infrastructure/http/api-dom.module';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import { AtlasEventsService } from './events/atlas-events.service';
import { AtlasSyncService } from './services/atlas-sync.service';
import { AtlasPaymentService } from './services/atlas-payment.service';
import { AtlasMailService } from './services/atlas-mail.service';
import { AtlasPaymentController } from './controllers/atlas-payment.controller';

@Module({
  imports: [ApiDomModule, PrismaModule],
  controllers: [AtlasPaymentController],
  providers: [
    AtlasEventsService,
    AtlasSyncService,
    AtlasPaymentService,
    AtlasMailService,
  ],
  exports: [
    AtlasEventsService,
    AtlasSyncService,
    AtlasPaymentService,
    AtlasMailService,
  ],
})
export class AtlasModule {}
