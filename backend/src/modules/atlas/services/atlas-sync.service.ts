import { PlatformSyncPersistenceService } from '../../platform-core/platform-sync-persistence.service';
import { getPlatformIntegrationValue } from '../../platform-integrations/platform-integrations.store';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { AtlasEventsService } from '../events/atlas-events.service';
import { PAYMENT_GATEWAY } from '../../../core/services/payment-gateway.interface';
import type { IPaymentGateway } from '../../../core/services/payment-gateway.interface';

/**
 * AtlasSyncService — Sincroniza transações do Atlas a partir da API v3 da DOM.
 *
 * IMPORTANTE: Usa a DOM API v3 DIRETAMENTE (never api-dom.jbmidia.com).
 * Autenticação: Authorization Bearer {ATLAS_DOM_TOKEN}
 * Filtra transações cuja descrição contenha "atlas".
 */
@Injectable()
export class AtlasSyncService implements OnModuleInit {
  private readonly logger = new Logger(AtlasSyncService.name);

  constructor(
    private readonly syncCore: PlatformSyncPersistenceService,
    private readonly prisma: PrismaService,
    private readonly events: AtlasEventsService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: IPaymentGateway,
  ) {}

  async onModuleInit() {
    const enabled =
      getPlatformIntegrationValue('ATLAS', 'ENABLE_DOM_SYNC') === 'true';
    this.logger.log(
      `[ATLAS] Sync service initialized (DOM API v3 mode; ${enabled ? 'enabled' : 'disabled'})`,
    );
  }

  async handleSync() {
    return this.syncCore.poll('ATLAS');
  }

  async syncFull(): Promise<any> {
    return this.syncCore.history('ATLAS');
  }
}
