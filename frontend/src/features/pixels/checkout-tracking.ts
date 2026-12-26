import type { ApiClient } from '@/services/api/api.client';

/** Eventos do checkout, na ordem do funil; os rótulos traduzem o contrato do servidor. */
export const CHECKOUT_EVENTS = [
  { name: 'PageView', label: 'Abriu o checkout' },
  {
    name: 'InitiateCheckout',
    label: 'Início do checkout',
    hint: 'Deixe desligado se a sua integração já envia este evento: seria contado em dobro.',
  },
  { name: 'AddToCart', label: 'Marcou um order bump' },
  { name: 'PixCopiado', label: 'Copiou o código PIX' },
  { name: 'AddPaymentInfo', label: 'Informou o pagamento' },
  { name: 'PixGerado', label: 'PIX gerado' },
  { name: 'CartaoRecusado', label: 'Cartão recusado' },
  { name: 'BoletoGerado', label: 'Boleto gerado' },
  { name: 'Purchase', label: 'Compra paga' },
] as const;

export type ConsentMode = 'granted-only' | 'unless-rejected';
export type CheckoutTrackingConfig = {
  version: number;
  enabled: boolean;
  events: string[];
  consentMode: ConsentMode;
};
export type DeliveryStatus =
  'pending' | 'delivered' | 'failed' | 'cancelled' | 'test' | 'no_consent';
export type TrackingDelivery = {
  id: string;
  eventName: string;
  level: string;
  pixelId: string;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  eventAt: string;
};

export const LEVEL_LABEL: Record<string, string> = {
  platform: 'plataforma',
  offer: 'oferta',
  affiliate: 'afiliado',
  coproducer: 'coprodutor',
};

export const eventLabel = (name: string) =>
  CHECKOUT_EVENTS.find((e) => e.name === name)?.label ?? name;

/** Estado da entrega para a tela; pendente com erro já foi recusado ao menos uma vez. */
export function deliveryLabel(
  row: Pick<TrackingDelivery, 'status' | 'lastError'>,
): string {
  switch (row.status) {
    case 'delivered':
      return 'Entregue';
    case 'failed':
      return 'Não entregue';
    case 'cancelled':
      return 'Cancelado';
    case 'test':
      return 'Teste';
    case 'no_consent':
      return 'Sem consentimento';
    default:
      return row.lastError ? 'Tentando de novo' : 'Na fila';
  }
}

function parseConfig(value: unknown): CheckoutTrackingConfig {
  const row = value as Partial<CheckoutTrackingConfig> | null;
  if (
    !row ||
    !Number.isSafeInteger(row.version) ||
    typeof row.enabled !== 'boolean' ||
    !Array.isArray(row.events)
  )
    throw new Error('Resposta de rastreio inválida');
  return {
    version: row.version as number,
    enabled: row.enabled,
    events: row.events,
    consentMode:
      row.consentMode === 'unless-rejected'
        ? 'unless-rejected'
        : 'granted-only',
  };
}

export async function getCheckoutTracking(api: ApiClient, path: string) {
  const response = await api.get<{ data: unknown }>(path, {
    cache: 'no-store',
  });
  return parseConfig(response?.data);
}

export async function saveCheckoutTracking(
  api: ApiClient,
  path: string,
  config: CheckoutTrackingConfig,
) {
  const response = await api.put<{ data: unknown }>(path, config);
  return parseConfig(response?.data);
}

export async function getTrackingDeliveries(api: ApiClient, path: string) {
  const response = await api.get<{ data?: { events?: TrackingDelivery[] } }>(
    path,
    { cache: 'no-store' },
  );
  return response?.data?.events ?? [];
}
