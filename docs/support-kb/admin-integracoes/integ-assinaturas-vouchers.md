---
id: integ-assinaturas-vouchers
titulo: Assinaturas, vouchers e cupons pela API (planos, status, PAGATG, BETAI)
persona: integrador
visibilidade: integrador
area: integracoes/assinaturas
palavras_chave:
  [
    assinatura,
    plano,
    subscriptions/plans,
    frequency,
    SEMANAL,
    MENSAL,
    ANUAL,
    voucher,
    cupom,
    discountRate,
    discountAmountCents,
    BETAI,
    billing,
    PAGATG,
    saas/access,
    pausa,
    resume,
  ]
fontes:
  - backend/src/modules/platform-core/platform-subscription-capabilities.controller.ts
  - backend/src/modules/platform-core/platform-voucher-capabilities.controller.ts
  - backend/src/modules/platform-core/platform-subscription-capabilities.dto.ts
  - docs/business-rules.md
  - docs/guides/generic-billing-workspace-integration.md
---

# Assinaturas, vouchers e cobrança por quantidade

**Objetivo**
Orientar integrações que criam planos/assinaturas, vouchers e cobranças recorrentes.

**Pré-requisitos**

- Escopos `subscriptions:read|write`, `vouchers:read|write`, `billing:read|write` (BETAI) cadastrados. Assinaturas exigem adquirente **DOM**.

## Passo a passo

**Assinaturas**

1. Criar plano (BETAI, PAGATG, CONTROLE-MOTORISTA, CONTROLE-PATRIMONIAL): `POST /platforms/:tag/subscriptions/plans` com `{ name, amountCents, frequency, description? }`; `frequency` = SEMANAL, MENSAL ou ANUAL.
2. Importar plano existente (PAGATG): `POST /platforms/:tag/subscriptions/plans/import`.
3. Status: `GET /platforms/:tag/subscriptions/:code/status` (só assinatura da plataforma e do dono atual).
4. Acesso SaaS: `GET /platforms/:tag/saas/access?email=...`; assinantes e pausa/retomada em `/platforms/:tag/saas/subscribers`.

**Vouchers (PAGATG)**

1. `GET /platforms/PAGATG/vouchers` lista; `POST` cria; `POST /validate` valida; `PATCH /:id` atualiza; `DELETE /:id` remove.
2. Desconto percentual: `discountRate` decimal de 0 a 1; fixo: `discountAmountCents` inteiro. Pode usar `offerCodes` (ofertas do próprio dono) e `offerCode` na validação.

**BETAI**

1. `POST /platforms/BETAI/billing` com `{ amountCents, title?, dueDate?, email? }`; `GET /billing/:code/status`; `POST /billing/subscriptions/cancel` com `{ code }`.

**Cobrança por quantidade (API interna)**

1. Serviços internos usam `/internal/billing/contracts` com `x-internal-token` para registrar contratos, consultar e alterar quantidade (aumento cobra proporcional; redução fica `SCHEDULED` até o fim do ciclo).

## Resultado/estados

- Pausa congela os dias restantes; retomada os restaura. Produto/dono inativo bloqueia a operação.
- Assinatura expirada gera `subscription_expired` após o fim do acesso pago (não no ato do cancelamento).
- Cupom em oferta: o desconto vale só no primeiro ciclo de assinaturas, não vale com período de teste nem upsell/downsell; o uso só é consumido quando a cobrança é paga.

## Regras e limites

- Plano via Frendz retorna 422 antes de gravar.
- Voucher: dono/canal são forçados; corpo não escolhe dono ou recurso. ID precisa pertencer ao dono atual e canal PAGATG.
- Exclusão local de histórico de assinantes exige admin master e status cancelado/inativo reconsultado na adquirente; nada é apagado na adquirente.
- Cancelamento BETAI usa o token DOM do ambiente e devolve a quantidade de cancelamentos remotos bem-sucedidos.
- Valores em centavos; `/internal/billing` usa strings decimais em reais.

## Erros e mensagens comuns

- 422 `PLATFORM_CAPABILITY_UNAVAILABLE` -> adquirente não é DOM ou capacidade inexistente (ex. Frendz para plano).
- 403 "Credencial sem permissão para operação" -> faltou escopo.
- 403 "Produto/dono inativo" -> reativar.
- 409 `PLAN_PLATFORM_CONFLICT` -> código de plano já pertence a outro produto.
- 409 em alteração de quantidade -> versão do contrato (`expectedVersion`) ou chave idempotente divergente.

## Perguntas frequentes

1. **Cliente não consegue assinar.** Verifique adquirente da plataforma (DOM) e plano ativo.
2. **Cupom não aplicou.** Pode ser trial/upsell/downsell, canal não permitido ou oferta fora de `applicablePlans`.
3. **Cancelamento corta o acesso na hora?** Não; vale até `accessEndsAt`.
4. **Diminuir quantidade gera crédito?** Não; entra no ciclo seguinte.
5. **Como pausar assinante SaaS?** Rotas de assinantes com `subscriptions:write`.

## Quando escalar

- Divergência entre assinatura na DOM e status local, cobrança proporcional sem aplicação, cancelamentos parciais: engenharia.

## Lacunas/incertezas

- Aliases `/internal/betai/*` e `/admin/betai` de mensalidades (retirados) não estão detalhados aqui.
