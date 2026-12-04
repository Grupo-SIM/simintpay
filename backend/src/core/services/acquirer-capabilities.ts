import { Acquirer } from './acquirer.enum';
import type { PaymentMethod } from '@prisma/client';

/**
 * O que cada adquirente executa. A SimIntPay é dona de planos e recorrência;
 * o adquirente só precisa executar cobranças avulsas. Uma oferta recorrente
 * automática exige `chargeStoredCard`; sem isso a renovação é paga pelo comprador.
 */
export type AcquirerCapabilities = {
  methods: ReadonlySet<PaymentMethod>;
  /** Parcelamento máximo no cartão (1 = só à vista). */
  maxInstallments: number;
  /** Cobra um cartão previamente salvo sem o comprador presente. */
  chargeStoredCard: boolean;
  /** Estorna (total/parcial) pela API da adquirente, iniciado na SimIntPay. */
  refund: boolean;
};

const CAPABILITIES: Record<Acquirer, AcquirerCapabilities> = {
  [Acquirer.DOM]: {
    methods: new Set<PaymentMethod>([
      'PIX',
      'CREDIT_CARD',
      'DEBIT_CARD',
      'BOLETO',
    ]),
    maxInstallments: 12,
    // A DOM aceita POST /transactions com um token de cartão (já usado nas cobranças de
    // assinatura, `upsell: true`). Gap: nenhum checkout atual devolve um token reutilizável
    // (o token do link é do frontend; o reutilizável só sai de customers/:id/card-token,
    // que exige PAN no servidor, ou da assinatura DOM). Não validado em produção.
    chargeStoredCard: true,
    refund: true,
  },
  // Escopo v1 da Frendz: PIX ponta a ponta (ver FrendzClient).
  [Acquirer.FRENDZ]: {
    methods: new Set<PaymentMethod>(['PIX']),
    maxInstallments: 1,
    chargeStoredCard: false,
    refund: false,
  },
};

export function acquirerCapabilities(acquirer: Acquirer): AcquirerCapabilities {
  return CAPABILITIES[acquirer] ?? CAPABILITIES[Acquirer.DOM];
}

/** Meios pedidos que o adquirente não executa; vazio quando a combinação é válida. */
export function unsupportedMethods(
  acquirer: Acquirer,
  requested: readonly PaymentMethod[],
): PaymentMethod[] {
  const { methods } = acquirerCapabilities(acquirer);
  return requested.filter((method) => !methods.has(method));
}
