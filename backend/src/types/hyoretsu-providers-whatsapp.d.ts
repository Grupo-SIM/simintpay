declare module '@hyoretsu/providers/whatsapp' {
  export interface WhatsAppAttachment {
    filename: string;
    mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
    url: string;
  }
  export interface WhatsAppMessage {
    attachments?: WhatsAppAttachment[];
    text: string;
  }
  export abstract class WhatsAppProvider {
    abstract getSessionStatus(sessionName?: string): Promise<string>;
    abstract sendMessage(
      phone: string,
      message: WhatsAppMessage,
      sessionName?: string,
    ): Promise<void>;
    sendText(phone: string, text: string, sessionName?: string): Promise<void>;
  }
  export enum WhatsAppProvidersEnum {
    WAHA = 'waha',
  }
  export const whatsAppProviders: Record<
    'waha',
    () => Promise<new () => WhatsAppProvider>
  >;
}
