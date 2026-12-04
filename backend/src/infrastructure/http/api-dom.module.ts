import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import {
  PAYMENT_GATEWAY,
  PAYMENT_GATEWAY_DOM,
} from '../../core/services/payment-gateway.interface';
import { ApiDomClient } from './api-dom.client';
import { PaymentGatewayResolver } from './payment-gateway.resolver';

/**
 * Módulo de gateways de pagamento (múltiplas adquirentes).
 *
 * Retrocompat: `PAYMENT_GATEWAY` continua sendo o ApiDomClient — os ~40 pontos
 * que injetam esse token NÃO mudam e seguem falando com a DOM.
 *
 * Novos: `PAYMENT_GATEWAY_DOM` expõe o client, e
 * o `PaymentGatewayResolver` o resolve por loja/tenant. Use-cases que
 * precisam rotear (PIX v1) injetam o resolver.
 */
@Module({
  imports: [HttpModule],
  providers: [
    ApiDomClient,
    PaymentGatewayResolver,
    // Token histórico → DOM (inalterado para os consumidores existentes).
    { provide: PAYMENT_GATEWAY, useExisting: ApiDomClient },
    // Tokens por adquirente.
    { provide: PAYMENT_GATEWAY_DOM, useExisting: ApiDomClient },
  ],
  exports: [
    ApiDomClient,
    PAYMENT_GATEWAY,
    PAYMENT_GATEWAY_DOM,
    PaymentGatewayResolver,
  ],
})
export class ApiDomModule {}
