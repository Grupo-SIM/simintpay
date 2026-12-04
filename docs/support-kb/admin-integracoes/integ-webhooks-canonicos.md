---
id: integ-webhooks-canonicos
titulo: Webhooks canônicos (entrada da adquirente e eventos assinados de saída)
persona: integrador
visibilidade: integrador
area: integracoes/webhooks
palavras_chave:
  [
    webhook,
    x-webhook-signature,
    x-simintpay-signature,
    HMAC-SHA256,
    WEBHOOK_SECRET,
    WEBHOOK_URL,
    purchase_approved,
    subscription_renewed,
    outbox,
    eventId,
    retentativa,
    x-simpay-token,
    DOM,
  ]
fontes:
  - backend/src/modules/platform-core/platform-webhook.controller.ts
  - docs/central-sales-api.md
  - docs/webhook-queues.md
  - docs/business-rules.md
  - docs/guides/delivery-canonical-integration.md
---

# Webhooks canônicos

**Objetivo**
Explicar (1) o webhook que **chega** à SimIntPay vindo da adquirente e (2) os eventos assinados que a SimIntPay **envia** para a URL da plataforma.

**Pré-requisitos**

- `WEBHOOK_SECRET` e `WEBHOOK_URL` configurados na plataforma (ver `integ-criar-plataforma-e-tokens`).

## Passo a passo

**A. Entrada da adquirente**

1. Rota: `POST /platforms/:tag/webhooks/:acquirer` (resposta `200 { status: "ok" }`).
2. Autenticação: header `x-webhook-signature` = HMAC-SHA256 hexadecimal do **corpo bruto** com o `WEBHOOK_SECRET` da plataforma. Comparação em tempo constante.
3. A SimIntPay valida adquirente e marca (tag) da transação antes de processar; o valor líquido vem do lançamento persistido, nunca do corpo recebido.

**B. Saída para a plataforma (eventos assinados)**

1. A SimIntPay envia `POST` para `WEBHOOK_URL` com header `x-simintpay-signature` = HMAC-SHA256 hexadecimal dos bytes exatos do JSON com o `WEBHOOK_SECRET`. Valide a assinatura **antes** de interpretar o payload e não reserialize o JSON.
2. Eventos: `purchase_approved`, `purchase_refunded`, `chargeback`, `refund_requested` (mediação), `card_declined`, `pix_generated`, `pix_expired`, `subscription_activated`, `subscription_renewed`, `subscription_expired`.
3. Campos (valores em centavos, sufixo `Cents`; também campos legados em reais `amountCharged`/`netAmount`): `eventId`, `occurredAt`, `orderId`, `linkId`, `offerId`, `chargeId`, `contractId`, `planName`, `paymentMethod`, `frequencyType`, `tracking`, `affiliate`, `items` e dados do comprador sem CPF/CNPJ no payload do canal assinado.
4. Delivery: `POST ${SIM_DELIVERY_CANONICAL_WEBHOOK_URL}/:companyId/events` com `kind` `payment.updated` ou `withdrawal.updated`, `eventId`, `platformId`, `externalMerchantId`, `status`, `updatedAt`, `requestId`.

## Resultado/estados

- Entrega "pelo menos uma vez": deduplique por `eventId`. `subscription_renewed`: `eventId = sha256(plataforma:orderId:subscription_renewed)`.
- Retentativas: respostas 5xx, 408, 429 ou sem resposta são repetidas (ciclo de 250 ms a 5 min em memória e varredura durável a cada minuto para cobranças pagas/estornadas dos últimos 7 dias; expirações varridas a cada 5 minutos). Resposta 4xx definitiva e URL insegura (host interno, credenciais na URL, DNS privado) não são repetidas.
- `subscription_expired` não sai no cancelamento: o acesso vai até `accessEndsAt`.
- Compatibilidade: o header legado `x-simpay-token` (igual ao segredo da plataforma) acompanha cinco eventos para receptores antigos; o token global estático não existe mais.
- Webhook de oferta (`Offer.metadata.webhookUrl`): formato legado em **reais**, header `x-simpay-token`.

## Regras e limites

- `WEBHOOK_SECRET` ausente: webhook de entrada responde 401 "Webhook não configurado".
- Entrada canônica sem snapshot de líquido responde 422 `PLATFORM_CAPABILITY_UNAVAILABLE` (`webhooks.net-snapshot`).
- Adquirente do caminho diferente da plataforma: 422 `PLATFORM_CAPABILITY_UNAVAILABLE` (`webhooks.<acquirer>`).
- Transição financeira usa comparação de status; concorrente perdedor não credita saldo nem comissão. Pagamento concluído não regride para pendente/falha.
- DOM em `/pagatg/webhook` valida JWT HS256 no campo `signature` com o token da DOM; sem assinatura = 401.
- Falhas de processamento: até três tentativas, depois fila de falhas para análise manual.

## Erros e mensagens comuns

- 401 "Assinatura ou corpo ausente" -> faltou `x-webhook-signature` ou corpo bruto.
- 401 "Assinatura inválida" -> segredo errado, corpo alterado/reserializado.
- 401 "Webhook não configurado" -> plataforma sem `WEBHOOK_SECRET`.
- 422 `PLATFORM_CAPABILITY_UNAVAILABLE` -> ver `integ-idempotencia-e-erros`.
- Seu endpoint recebe o mesmo evento duas vezes -> normal; use `eventId`.

## Perguntas frequentes

1. **Não recebo webhooks.** Confira `WEBHOOK_URL` (HTTP(S) público; URL privada é bloqueada) e se responde 2xx rapidamente.
2. **Assinatura nunca bate.** Use os bytes brutos do corpo, HMAC-SHA256 hex e o segredo atual (após rotação, o antigo não vale).
3. **Evento duplicado.** Deduplique por `eventId`.
4. **Quando o evento de renovação chega?** Cada cobrança paga que não é a primeira nem reativação.
5. **O CPF vem no webhook?** Não no canal assinado.
6. **Posso testar?** Não há botão de reenvio no código lido; peça apoio à engenharia.

## Quando escalar

- Eventos que não chegam mesmo com URL válida, filas `<queue>.failed`, divergência de valor líquido: engenharia.

## Lacunas/incertezas

- Não há tela de reenvio manual de webhook de saída nos arquivos lidos.
