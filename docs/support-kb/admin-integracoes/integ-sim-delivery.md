---
id: integ-sim-delivery
titulo: Integração Sim Delivery (empresas, credenciais delegadas, pagamentos e eventos)
persona: integrador
visibilidade: integrador
area: integracoes/delivery
palavras_chave:
  [
    Sim Delivery,
    Delivery,
    companyId,
    platform-registrations,
    PENDING_OWNER,
    READY,
    accessToken,
    webhookSecret,
    x-provisioning-token,
    taxas aditivas,
    coprodução,
    itemsAmountCents,
    deliveryAmountCents,
    merchantDocument,
  ]
fontes:
  - docs/guides/delivery-canonical-integration.md
  - docs/business-rules.md
  - backend/src/modules/integrations/provision-delivery-owner.service.ts
  - backend/src/modules/integrations/delivery-platform-registration.ts
  - backend/src/modules/platform-core/platform-merchants.controller.ts
---

# Integração Sim Delivery

**Objetivo**
Explicar como empresas do Sim Delivery recebem plataforma, credencial e operam pagamentos/saques na SimIntPay.

**Pré-requisitos**

- Operador com `x-provisioning-token` (credencial de serviço) para o bootstrap. Operações financeiras usam credencial delegada da empresa.

## Passo a passo

1. Reservar plataforma da empresa: `PUT /platform-registrations/:companyId` com `{ slug, legalName }` -> `{ id, status: "PENDING_OWNER" }` (sem usuário, senha ou carteira).
2. Concluir com o dono: `PUT /platform-registrations/:companyId/owner` com `slug`, `legalName`, `email`, `password?`, `cnpj?` -> `{ id, status: "READY", platform: { id, tag }, merchant: { id }, credentials: { accessToken, webhookSecret } }`. Use `platform.id` para a plataforma (o `id` da raiz é do comerciante).
3. Sem senha, o dono recebe link próprio da SimIntPay para definir senha.
4. Compatibilidade antes de ativar credenciais: `POST /platform-registrations/:companyId/compatibility` com `{ references: [...] }` (até 500; somente leitura -> `{ compatible, conflicts }`).
5. Operar: base `/platforms/:tag/merchants/:companyId` com header `x-access-token` da empresa: `PUT` raiz (`{ cnpj, legalName }`), `POST /customers`, `POST /customers/:id/card-tokens`, `POST /payments/quote`, `POST /payments`, `GET /payments/:reference`, `GET /payment-attempts/:key`, `GET /finance/summary`, saques (`quote`, criar, listar, detalhe), `POST /finance/reconciliation/payments` (`{ paymentIds, dryRun: true }`).
6. Eventos: ver `integ-webhooks-canonicos` (`x-simintpay-signature`).

## Resultado/estados

- Repetir os PUTs de reserva/dono após concluir **recupera** credenciais existentes; não rotaciona senha/token/segredo nem zera saldo.
- O id da reserva vira o id da plataforma nova; vínculos legados preservam o id original. Mudança de slug acompanha a reserva apenas antes da conclusão.
- Taxas aditivas (Delivery): quatro totais `orderPct`, `orderFixed`, `productPct`, `productFixed` com `additiveRevision`; atualização com revisão divergente retorna 409.
- Cotação devolve `totalAmountCents`, `additiveFeeCents`, `buyerInterestCents`, `sellerFeeCents`, `netAmountCents`.
- Saldo/saque por documento: `GET /finance/summary?document=<cpf|cnpj>`.

## Regras e limites

- Token delegado não acessa outra empresa nem rotas gerais da plataforma. Escopos: `customers:manage`, `cards:tokenize`, `payments:create|read|allocate`, `finance:read|withdraw`, `merchants:manage`, `sync:run`.
- Valores em centavos. PAN/CVV só na tokenização; nunca persistir.
- Coprodução ativa exige `itemsAmountCents` + `deliveryAmountCents` (soma = `amountCents`); só os itens são repartidos, frete integral à empresa.
- `merchantDocument` (CPF/CNPJ só dígitos) registra o documento da venda; não altera taxa nem carteira.
- Timeout não autoriza nova cobrança: consultar `payment-attempts` com a mesma chave. `PAYMENT_PROCESSING`/`IDEMPOTENCY_CONFLICT` não são recusa do cartão.
- Estorno automático indisponível: Delivery usa alternativa manual. Cartão antigo sem BIN real exige redigitação.
- Ordem de publicação: SimIntPay antes do Delivery. Custos de adquirente não contratados não são estimados.

## Erros e mensagens comuns

- 400 `COPRODUCTION_BASE_INVALID` / `COPRODUCTION_BASE_REQUIRED` -> divisão itens/frete ausente ou inválida.
- 409 `QUOTE_CHANGED` -> total mudou; recotar.
- 422 `PAYMENT_LANE_DISABLED` -> modalidade desabilitada (`disabledPaymentLanes`).
- 401 "Credencial inválida para comerciante" / 403 "Credencial sem permissão para operação" / 401 "Comerciante inativo".
- 400 "Saldo insuficiente no documento".
- 409/422 de conflito de titular: e-mail/CNPJ de outra conta, conta inativa/expurgada, ambiguidade de plataformas -> exige revisão administrativa; nenhuma plataforma substituta é criada.
- 422 de vínculo legado ausente/ambíguo (`LEGACY_MERCHANT_KEYS`) -> nunca escolhe a empresa automaticamente.

## Perguntas frequentes

1. **Recriei o dono e os saldos zeraram?** Não, repetições não zeram saldo nem rotacionam credenciais.
2. **A empresa mudou de nome/slug.** Antes da conclusão a reserva acompanha; depois, tag e namespace ficam estáveis.
3. **Pagamento em timeout.** Consultar tentativa; não recobrar.
4. **Por que o comprador paga mais que o preço?** Juros repassados e taxas aditivas (conforme modo).
5. **Coprodutores recebem sobre o frete?** Não, só sobre os itens.
6. **Credencial vazou.** Escalar para engenharia/admin para rotacionar.

## Quando escalar

- Empresa histórica sem vínculo claro, múltiplas plataformas do titular, conflito de documento/e-mail, inbox/outbox com erro: engenharia.

## Lacunas/incertezas

- Códigos HTTP exatos de alguns conflitos de titular não foram verificados.
