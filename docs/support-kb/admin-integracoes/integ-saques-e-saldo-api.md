---
id: integ-saques-e-saldo-api
titulo: Saques e saldo pela API (/platforms/:tag/finance/...)
persona: integrador
visibilidade: integrador
area: integracoes/financeiro
palavras_chave:
  [
    saque,
    withdrawals,
    finance/withdrawals,
    quote,
    pixKey,
    idempotencyKey,
    finance/summary,
    finance/balance,
    saldo atribuído,
    walletScope,
    document,
    comprovante,
    taxa de saque,
    receiptAvailable,
  ]
fontes:
  - backend/src/modules/platform-core/platform-operations.controller.ts
  - backend/src/modules/platform-core/platform-merchants.controller.ts
  - backend/src/modules/unified-platform/finance/platform-finance.service.ts
  - docs/business-rules.md
  - docs/guides/delivery-canonical-integration.md
---

# Saques e saldo pela API

**Objetivo**
Consultar saldo/transações e solicitar saques de forma programática, entendendo taxa, idempotência e escopo da carteira.

**Pré-requisitos**

- `x-access-token` com `finance:read` (consultas) e `finance:withdraw` (solicitar saque).
- Rotas por plataforma: `/platforms/:tag/finance/...`; por comerciante (Delivery): `/platforms/:tag/merchants/:companyId/finance/...`.

## Passo a passo

1. Saldo/resumo: `GET /platforms/:tag/finance/summary` e `GET /platforms/:tag/finance/balance` (saldo contábil atribuído à plataforma em centavos, com `balanceBasis: persisted-net`, reservas pendentes e `historicalAttributionComplete`).
2. Transações: `GET /platforms/:tag/finance/transactions` (`page`, `limit`, `status`, `startDate`, `endDate`, `search`). Máquinas: `GET .../finance/machines` (`limit` até 100).
3. Configuração de taxa: `GET /platforms/:tag/finance/config`.
4. Cotar saque (Delivery): `POST .../merchants/:companyId/finance/withdrawals/quote` com `{ amountCents }` bruto -> `grossAmountCents`, `feeCents`, `netAmountCents`.
5. Solicitar: `POST .../finance/withdrawals` com `{ amountCents, pixKey, idempotencyKey }` (bruto). A resposta traz o líquido em `amountCents`, `requestId` e timestamps. No Delivery também aceita `document` (+ `includeUnattributed`).
6. Acompanhar: `GET .../finance/withdrawals` (`page`, `limit`), `GET .../finance/withdrawals/:id` e `GET .../finance/withdrawals/:id/receipt` (comprovante armazenado, se visível).
7. Status chegam por evento `withdrawal.updated` (Delivery) ou consulta.

## Resultado/estados

- Saque nasce pendente, com reserva do valor bruto na carteira; a decisão é do admin (ver `admin-aprovar-rejeitar-saques`).
- Status de saque (painel): Pendente, Aprovado, Recusado (rejeitado devolve o saldo).
- Disponível = max(0, saldo − bloqueado). Saldo atribuído da plataforma pode ser negativo; a disponibilidade projetada tem piso zero.
- Carteira é do usuário: dono com várias plataformas tem `walletScope=shared-owner`. No Delivery por documento: `walletScope=merchant-document`.

## Regras e limites

- Valores em centavos inteiros. `idempotencyKey` obrigatória; repetição com mesma chave não cria nova reserva (chave com outro contrato = 409).
- Um saque pendente por vez (`canRequest`).
- Taxa: Ebook/Pagatg precificam sobre o líquido (líquido = (bruto − taxa fixa) / (1 + taxa percentual), mínimo incide sobre o líquido); demais produtos usam base bruta; AreaFlix aplica só taxa fixa.
- Taxa fixa efetiva = maior taxa de saque das adquirentes ativas + extra configurado; saque mínimo vem da política. Default global de saque R$ 3,50 (overrides prevalecem).
- O saldo projetado **não autoriza** saque: vale a disponibilidade da carteira compartilhada.
- Com `document`: valida contra o saldo do documento (400 "Saldo insuficiente no documento") e exige o mesmo documento ao repetir a chave.

## Erros e mensagens comuns

- 400 "amountCents deve ser inteiro positivo" -> enviar centavos inteiros.
- 400 "pixKey obrigatório" / "idempotencyKey inválida".
- 400 "Carteira não encontrada".
- 400 "Saldo insuficiente no documento".
- 409 "Já existe saque em processamento" -> aguardar a decisão do saque pendente.
- 409 "Chave de idempotência reutilizada com outra operação" / "Chave idempotente pertence a outro contrato".
- 403 "Vínculo legado do comerciante alterado" / "Comerciante alterado ou inativo".
- 422 `FEE_POLICY_UNAVAILABLE` -> política de taxa/saque não configurada (admin).
- 404 "Saque não encontrado" / "Comprovante não disponível para este saque".

## Perguntas frequentes

1. **Por que recebi menos que pedi?** O valor pedido é bruto; o `amountCents` da resposta é o líquido após taxa.
2. **Saque ficou pendente.** Depende de aprovação manual do admin; não prometer prazo.
3. **Posso sacar o "saldo atribuído"?** Não; vale o disponível da carteira.
4. **Como repetir sem duplicar?** Mesma `idempotencyKey`.
5. **Comprovante não aparece.** Pode estar "Oculto" para o cliente ou ainda não anexado.
6. **Qual a taxa?** Use a cotação (`quote`) ou `finance/config`; o atendente não deve citar valores de memória.

## Quando escalar

- Saque travado, saldo divergente do extrato, chave PIX errada em saque aprovado: engenharia/financeiro.

## Lacunas/incertezas

- Prazo de pagamento do PIX de saque não consta nas fontes.
