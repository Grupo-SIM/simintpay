# 0030 — Remoção completa da Frendz

Status: código concluído (migração gerada, NÃO aplicada em nenhum banco). Pré-requisito do plano 0029 apenas no sentido de que o enum `Acquirer` fica só com `DOM`.

## Objetivo

Apagar a Frendz do código: cliente, webhook, resolver de gateway, capacidades, chaves de integração, enum e docs.
A DOM passa a ser a única adquirente.

## Escopo levantado (`git grep -il frendz`, ~65 arquivos fora de `plans/`)

- Backend: `infrastructure/http/frendz.client.ts`, `frendz-product.service.ts`, `payment-gateway.resolver.ts`,
  `api-dom.module.ts`; `presentation/controllers/frendz-webhook.controller*.ts`, `webhook.module.ts`,
  `checkout.controller.ts`, `admin.controller.ts`, `platforms.controller.ts`; `modules/frendz/frendz.config.ts`;
  `core/services/acquirer*.ts`, `payment-gateway.interface.ts`; `financial-policy/acquirer-fees.service.ts`;
  `platform-core` (webhook adapter/controller, overview/seller reports, subscription capabilities, legacy contracts);
  `unified-platform` (finance, payments, dom-rejection); `platform-integration-keys.ts` (`FRENDZ_TOKEN`);
  `scripts/recover-from-transactions.*`; ~20 arquivos de teste.
- Schema: enum `Acquirer { DOM FRENDZ }` e comentários em `Transaction`/`Withdraw`; `Platform.acquirer`.
- Docs: `business-rules.md`, `legacy-platform-*.md/json`, `guides/admin-dom-transactions-frontend.md`.

## Riscos e decisões a tomar antes de executar

- **Dados existentes**: verificar (em banco local/cópia) se há `Transaction`, `Withdraw`, `Platform`, `ExternalRef` ou
  `StoredCardToken` com `acquirer = FRENDZ`. Remover o valor do enum exige migrar/arquivar essas linhas antes; **não
  executar migração em banco remoto** (fronteira local) — entregar o SQL e pedir autorização.
- Webhooks Frendz ainda configurados externamente passarão a 404; confirmar que não há tráfego vivo.
- Plataformas com `acquirer = FRENDZ` precisam ser reatribuídas ou desativadas antes.

## Fases

- [x] Fase 1 — Levantar dados `FRENDZ`: o usuário confirmou que não existem dados Frendz no banco; nada a migrar.
- [x] Fase 2 — Remover caminhos de código e testes (commits atômicos por pacote/módulo).
- [x] Fase 3 — Migração `20261204160000_remove_frendz_acquirer` recria o enum só com `DOM` e apaga a linha `FRENDZ` do `AcquirerCatalogue`.
- [x] Fase 4 — Docs e `PLATFORM_INTEGRATION_KEYS`; `git grep -i frendz` deve retornar vazio fora de `plans/done`.

## Pendências de validação

- A migração `20261204160000_remove_frendz_acquirer` foi escrita à mão e **não foi aplicada** em nenhum banco; aplicar
  (`prisma migrate deploy`) só com autorização. Ela falha se ainda houver linha com `FRENDZ`.
- Os inventários legados passaram de 113 para 112 contratos ativos (rota `/webhook/frendz` removida).
- Confirmar que nenhum webhook Frendz externo ainda aponta para o serviço (passarão a 404).
