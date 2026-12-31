import { Injectable } from '@nestjs/common';

export type SalesAgentItem = {
  name: string;
  amountCents: number;
  kind?: string;
};

export type SalesAgentContext = {
  step: number;
  /** FORM, PIX, CARD_DECLINED or BOLETO. */
  cartStep: string;
  customerName: string | null;
  storeName: string;
  offerName: string;
  amountCents: number;
  items: SalesAgentItem[];
  resumeUrl: string;
  canOfferCoupon: boolean;
  couponCode?: string | null;
};

/**
 * Reply generator used by the recovery worker. The fixed implementation is the fallback while the
 * unified sales-agent backend does not implement this contract.
 */
export interface SalesAgent {
  reply(context: SalesAgentContext): Promise<string>;
}

function firstName(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return first.slice(0, 40);
}

function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function itemSummary(context: SalesAgentContext): string {
  if (context.items.length <= 1) return context.offerName;
  const names = context.items.map((item) => item.name).join(', ');
  return names;
}

function optOutNote(): string {
  return '\n\nResponda PARAR para não receber mais mensagens.';
}

@Injectable()
export class FixedTextSalesAgent implements SalesAgent {
  async reply(context: SalesAgentContext): Promise<string> {
    const greeting = context.customerName
      ? `Oi, ${firstName(context.customerName)}!`
      : 'Oi!';
    const product = itemSummary(context);
    const price = money(context.amountCents);
    const store = context.storeName || context.offerName;

    if (context.step >= 3) {
      return (
        `${greeting} Última mensagem sobre a sua compra de ${product} (${price}) na ${store}. ` +
        `Se ainda quiser concluir, é só abrir: ${context.resumeUrl}` +
        (context.couponCode
          ? ` Use o cupom ${context.couponCode} no link (limitado a 1 uso).`
          : context.canOfferCoupon
            ? ' Se precisar de uma condição especial, responda por aqui.'
            : '') +
        optOutNote()
      );
    }

    if (context.step === 2) {
      return (
        `${greeting} Passando para saber se ficou alguma dúvida sobre entrega ou pagamento de ${product} na ${store}. ` +
        `Você pode concluir com segurança por aqui: ${context.resumeUrl}` +
        (context.couponCode
          ? ` Use o cupom ${context.couponCode} no link (limitado a 1 uso).`
          : context.canOfferCoupon
            ? ' Se preferir, responda que eu vejo uma condição para você.'
            : '') +
        optOutNote()
      );
    }

    if (context.cartStep === 'CARD_DECLINED') {
      return (
        `${greeting} Não conseguimos concluir o pagamento de ${product} (${price}) na ${store}. ` +
        `Você pode tentar de novo, inclusive com outro meio de pagamento, neste link: ${context.resumeUrl}` +
        optOutNote()
      );
    }
    if (context.cartStep === 'PIX') {
      return (
        `${greeting} Seu pagamento de ${product} (${price}) na ${store} ainda está aguardando o PIX. ` +
        `Para ver o código ou gerar um novo: ${context.resumeUrl}` +
        optOutNote()
      );
    }
    if (context.cartStep === 'BOLETO') {
      return (
        `${greeting} O boleto de ${product} (${price}) na ${store} ainda está em aberto. ` +
        `Para ver o boleto e o vencimento: ${context.resumeUrl}` +
        optOutNote()
      );
    }
    return (
      `${greeting} Vi que você começou a compra de ${product} (${price}) na ${store} e não concluiu. ` +
      `Posso ajudar com alguma dúvida? Para terminar, é só abrir: ${context.resumeUrl}` +
      optOutNote()
    );
  }
}
