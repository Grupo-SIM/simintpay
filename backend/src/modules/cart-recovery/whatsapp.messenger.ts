import { Injectable } from '@nestjs/common';
import {
  WhatsAppProvidersEnum,
  whatsAppProviders,
  type WhatsAppProvider,
} from '@hyoretsu/providers/whatsapp';

export class WhatsAppNotConfiguredError extends Error {}

/**
 * Thin boundary over `@hyoretsu/providers/whatsapp`. The driver comes from `WHATSAPP_DRIVER`
 * (`waha` by default) and its connection settings from the provider's environment variables.
 */
@Injectable()
export class WhatsAppMessenger {
  private provider: WhatsAppProvider | null = null;
  private driver: string | null = null;

  isConfigured(): boolean {
    const driver = process.env.WHATSAPP_DRIVER;
    if (!driver || driver !== WhatsAppProvidersEnum.WAHA) return false;
    return Boolean(process.env.WAHA_BASE_URL);
  }

  private async getProvider(): Promise<WhatsAppProvider> {
    if (!this.isConfigured())
      throw new WhatsAppNotConfiguredError('WhatsApp não configurado');
    const driver = (process.env.WHATSAPP_DRIVER ??
      WhatsAppProvidersEnum.WAHA) as keyof typeof whatsAppProviders;
    if (!this.provider || this.driver !== driver) {
      const Provider = await whatsAppProviders[driver]();
      this.provider = new Provider();
      this.driver = String(driver);
    }
    return this.provider;
  }

  async sendText(phone: string, text: string, session: string): Promise<void> {
    const provider = await this.getProvider();
    await provider.sendText(phone, text, session || undefined);
  }

  async sessionStatus(session: string): Promise<string | null> {
    if (!this.isConfigured()) return null;
    const provider = await this.getProvider();
    return provider.getSessionStatus(session || undefined);
  }
}
