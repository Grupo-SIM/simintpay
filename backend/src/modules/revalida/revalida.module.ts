import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module';
import { ApiDomModule } from '../../infrastructure/http/api-dom.module';
import { RevalidaEventsService } from './events/revalida-events.service';
import { RevalidaSyncService } from './services/revalida-sync.service';
import { RevalidaDashboardService } from './services/revalida-dashboard.service';
import { RevalidaDashboardController } from './controllers/revalida-dashboard.controller';

@Module({
  imports: [PrismaModule, ApiDomModule],
  controllers: [RevalidaDashboardController],
  providers: [
    RevalidaEventsService,
    RevalidaSyncService,
    RevalidaDashboardService,
  ],
  exports: [RevalidaEventsService, RevalidaSyncService],
})
export class RevalidaModule {}
