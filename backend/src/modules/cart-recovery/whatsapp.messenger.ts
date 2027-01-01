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

  /**
   * Phone behind a hidden WhatsApp id (`...@lid`), null when WAHA does not know it. Not covered by
   * the provider package, hence the direct request.
   */
  async phoneOfLid(lid: string, session: string): Promise<string | null> {
    if (!this.isConfigured())
      throw new WhatsAppNotConfiguredError('WhatsApp não configurado');
    const base = process.env.WAHA_BASE_URL!.replace(/\/+$/, '');
    const apiKey = process.env.WAHA_API_KEY?.trim();
    const response = await fetch(
      `${base}/api/${encodeURIComponent(session)}/lids/${encodeURIComponent(lid)}`,
      {
        headers: apiKey ? { 'X-Api-Key': apiKey } : {},
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`WAHA lids: ${response.status}`);
    const { pn } = (await response.json()) as { pn?: string | null };
    return pn ? pn.split('@')[0] : null;
  }

  async sessionStatus(session: string): Promise<string | null> {
    if (!this.isConfigured()) return null;
    const provider = await this.getProvider();
    return provider.getSessionStatus(session || undefined);
  }
}
