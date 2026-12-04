---
id: integ-api-pagamentos-plataforma
titulo: API de pagamentos /platforms/:tag/payments (PIX e cartão)
persona: integrador
visibilidade: integrador
area: integracoes/pagamentos
palavras_chave:
  [
    payments,
    POST /platforms/:tag/payments,
    PIX,
    cartão,
    CREDIT_CARD,
    idempotencyKey,
    expectedTotalCents,
    quote,
    netAmountCents,
    centavos,
    tracking,
    aff,
    merchantDocument,
  ]
fontes:
  - backend/src/modules/unified-platform/payments/platform-payment.dto.ts
  - backend/src/modules/unified-platform/payments/platform-payments.service.ts
  - backend/src/modules/platform-core/platform-operations.controller.ts
  - docs/business-rules.md
  - docs/central-sales-api.md
---

# API de pagamentos da plataforma

**Objetivo**
Criar e consultar cobranças PIX e cartão de crédito de uma plataforma cadastrada.

**Pré-requisitos**

- `x-access-token` com `payments:create` (criar) / `payments:read` (consultar). Plataforma e dono ativos. Adquirente DOM (PIX também Frendz em plataformas genéricas).
- Valores sempre em **centavos inteiros**.

## Passo a passo

1. (Opcional, Delivery) cote: `POST /platforms/:tag/merchants/:companyId/payments/quote` com `{ amountCents, paymentMethod, installments?, items?, itemsAmountCents?, deliveryAmountCents? }` -> `{ feeMode, baseAmountCents, additiveFeeCents, buyerInterestCents, totalAmountCents, sellerFeeCents, netAmountCents, installments, additiveRevision }`. Nada é gravado.
2. Crie: `POST /platforms/:tag/payments` com:
   - `amountCents` (1 a 999999999999; base do vendedor), `paymentMethod` (`PIX` ou `CREDIT_CARD`), `idempotencyKey` (1-128 caracteres, obrigatório), `customer` { `name`, `email`, `document`, `documentType` (`CPF`|`CNPJ`), `phone?` }.
   - Cartão: `card` { `token`, `holderName`, `bin` (6-8), `brand`, `installments` (1-12) }.
   - Opcionais: `expectedTotalCents` (total mostrado ao comprador), `linkId` (link ativo da plataforma, mesmo valor), `description` (até 1000), `merchantDocument` (CPF/CNPJ só dígitos), `tracking` (utm_*, src, fbclid, fbc, fbp, `aff`), `items`, `itemsAmountCents` + `deliveryAmountCents` (juntos, somando `amountCents`).
3. Resposta: `transactionId`, `paymentId`, `status`, `amountCents`, `totalAmountCents`, `netAmountCents`, e para PIX `pixContent`, `qrCode`, `pixExpire`.
4. Consulte: `GET /platforms/:tag/payments/:paymentId` (referência da transação ou da adquirente; status após reconciliação necessária) e, no Delivery, `GET .../payment-attempts/:key` para recuperar a resposta por chave idempotente sem nova cobrança.
5. A confirmação final chega por webhook (ver `integ-webhooks-canonicos`) ou por polling.

## Resultado/estados

- Status da transação: `DRAFT`, `PENDING`, `COMPLETED`, `FAILED`, `REFUNDED`, `EXPIRED`, `IN_MEDIATION`, `CHARGEBACK`, `PENDING_REFUND`.
- Novas cobranças têm `settlementBasis=FINAL_NET`: crédito e estorno usam o líquido gravado na criação.
- Resposta `paid` da adquirente isoladamente não anuncia `COMPLETED`; webhook/reconciliação confirmam e creditam atomicamente.
- Cartão canônico DOM: PAN/CVV só transitam na tokenização; o BIN nunca deriva do token.

## Regras e limites

- Comprador paga: base + juros repassados + taxas aditivas (conforme modo de taxa); líquido do vendedor = base − taxas do vendedor.
- Mínimo de link: R$ 14,99. Valores mínimos de ofertas dependem de custo/taxa.
- Dono, plataforma e adquirente vêm da credencial; campos de identidade no corpo são rejeitados; campos desconhecidos geram 400.
- Frendz não suporta cartão canônico (422 explícito). Cobrança sem política financeira da modalidade ou com líquido negativo é bloqueada antes do gateway.
- Modalidade desabilitada em `disabledPaymentLanes` retorna 422 `PAYMENT_LANE_DISABLED`.

## Erros e mensagens comuns

- 409 `PAYMENT_PROCESSING` -> tentativa anterior em andamento/incerta; **não crie nova cobrança**, consulte pela mesma chave.
- 409 `IDEMPOTENCY_CONFLICT` -> mesma `idempotencyKey` com contrato diferente (valor, cliente, método, cartão/BIN/parcelas, itens).
- 409 `QUOTE_CHANGED` (com `expectedTotalCents` atual) -> refaça a cotação e confirme com o comprador.
- 400 `COPRODUCTION_BASE_INVALID` / `COPRODUCTION_BASE_REQUIRED` -> `itemsAmountCents` + `deliveryAmountCents` não somam `amountCents` ou faltam com coprodução ativa.
- 422 `PLATFORM_CAPABILITY_UNAVAILABLE` -> capacidade não existe para essa plataforma/adquirente.
- 400 "Plataforma definida pela credencial" -> enviou identidade no corpo.
- 409 `FEE_MISMATCH` (contrato `allocation` depreciado).
- Detalhes em `integ-idempotencia-e-erros`.

## Perguntas frequentes

1. **Cliente cobrado em duplicidade?** Com a mesma `idempotencyKey` não há nova cobrança; chaves novas geram nova cobrança.
2. **Timeout na criação.** Consulte pela mesma chave; só crie outra após resultado terminal comprovado.
3. **Posso mandar reais?** Não; centavos inteiros.
4. **PIX expira quando?** Veja `pixExpire` na resposta; evento `pix_expired` é enviado.
5. **Como identificar afiliado?** `tracking.aff` (3-40 caracteres `[A-Za-z0-9_-]`); inválido é descartado em silêncio.
6. **Parcelamento?** 1 a 12 no cartão; juros ao comprador só se o dono repassa.

## Quando escalar

- Cobrança `PENDING` por muito tempo com pagamento confirmado na adquirente, `PAYMENT_PROCESSING` persistente, divergência de líquido: engenharia.

## Lacunas/incertezas

- Prazos de expiração PIX dependem da adquirente; não confirmados nos arquivos.
