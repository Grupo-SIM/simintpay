# 0029 — Maquinetas disponíveis por plataforma, com configuração automática na adquirente

Status: planejado. Bloqueado na Fase 3 pela documentação da API de terminais da DOM (ver "Pendências").

## Objetivo

Hoje a maquineta de uma plataforma é só configuração: `MACHINE_SERIALS`/`MACHINE_DOCUMENTS` em `PlatformIntegration`,
lidas por `SyncMaquinetasUseCase` para atribuir vendas físicas. Nada cadastra o terminal na adquirente e não existe
estoque de terminais. Este plano cria o ciclo completo: estoque de maquinetas, atribuição a uma plataforma e
configuração automática do terminal na adquirente (DOM; a Frendz sai do código pelo plano 0030).

## Decisões

- **Fonte da verdade vira tabela.** `PlatformMachine` substitui `MACHINE_SERIALS`; `MACHINE_DOCUMENTS` segue como
  documento(s) da plataforma. Chaves antigas viram fallback somente leitura até o backfill (Fase 2) e depois saem de
  `PLATFORM_INTEGRATION_KEYS`.
- **Um serial pertence a uma plataforma por vez**: `@@unique([acquirer, serial])`. Plataforma `null` = disponível no estoque.
- **Quem opera**: admin cadastra o estoque, atribui e remove. Dono da plataforma solicita maquinetas disponíveis; o
  pedido só vira atribuição com aprovação do admin (admin atribuindo direto dispensa pedido). Dono só vê e pede as
  suas; nunca informa tag/plataforma por parâmetro (escopo vem da plataforma autenticada, como em `platformMachines`).
- **Configuração na adquirente é assíncrona e idempotente**, nunca dentro da transação de atribuição: a atribuição grava
  `PROVISIONING` e um job (padrão dos workers/outbox existentes) chama o adapter com retry e circuit breaker
  (reaproveitar o de `plans/done/0018-safe-acquirer-retry-breaker.md`). Falha deixa `FAILED` com `lastError` e botão
  de reprocessar; nada de estado `ACTIVE` sem confirmação da adquirente.
- **Porta `AcquirerTerminalProvisioner`** (`provision`, `deactivate`, `fetch`), um adapter por adquirente escolhido por
  `AcquirerCatalogue.syncAdapter`. Só DOM tem adapter. O `fetch` alimenta a reconciliação periódica.
- **Taxas não mudam**: continuam vindo de `FinancialPolicy`/`/admin/taxas` por tag; a maquineta só vincula serial ↔
  plataforma ↔ cadastro na adquirente.
- **Sem retroatividade**: reatribuir um serial não altera vendas já sincronizadas (mesma regra do sync atual); só vendas
  novas seguem o novo dono. Vendas físicas históricas conservam dono original.
- **Auditoria**: `PlatformMachineEvent` append-only (ator, de/para, motivo, resposta resumida da adquirente sem segredos).

## Modelo (Prisma, `backend/prisma/schema.prisma`)

- `PlatformMachine`: `id`, `acquirer Acquirer`, `serial`, `model?`, `platformId?`, `status`
  (`AVAILABLE | REQUESTED | PROVISIONING | ACTIVE | FAILED | DEACTIVATING | RETIRED`), `externalId?`,
  `requestedByUserId?`, `approvedByUserId?`, `provisionedAt?`, `lastError?`, `version` (concorrência otimista), timestamps.
- `PlatformMachineEvent`: `machineId`, `actorUserId?`, `type`, `fromStatus`, `toStatus`, `platformId?`, `metadata Json`, `createdAt`.
- Migração gerada localmente; **não aplicar em banco remoto** (fronteira local).

## Fases

- [ ] **Fase 1 — Modelo e domínio.** Schema + migração, serviço `PlatformMachineService` (máquina de estados,
      transações serializáveis, revalida plataforma/dono ativos), testes de integração via runner descartável.
- [ ] **Fase 2 — Sync lê a tabela.** `configuredMachinePlatforms()` passa a ler `PlatformMachine ACTIVE`; backfill
      de `MACHINE_SERIALS` existentes como `ACTIVE` (sem chamar adquirente) em script idempotente; remover as chaves
      de `PLATFORM_INTEGRATION_KEYS` depois do backfill.
- [ ] **Fase 3 — Provisionamento DOM.** Porta + adapter DOM em `infrastructure/http`, worker com retry/breaker,
      reconciliação periódica (cron no padrão de `sync-acquirer-fees.cron.ts`) que marca divergências. **Depende do contrato da API.**
- [ ] **Fase 4 — API.** Admin: estoque, atribuir/remover, aprovar/rejeitar pedido, reprocessar (`admin.controller` ou
      controller novo em `platform-core`). Plataforma: `GET /platforms/:tag/finance/machines/available`,
      `POST .../machines/requests` (escopados, `finance:read`/nova permissão `machines:write`). Seguir skill `backend-endpoint-sdk`.
- [ ] **Fase 5 — Interface.** Aba de estoque/atribuição em `/admin` e seção "Minhas maquinetas" em `/maquinetas`
      (disponíveis, pedir, status do provisionamento). Chaves i18n em todos os locales; validar com `ui-screenshot-validation`.
- [ ] **Fase 6 — Docs.** `docs/business-rules.md` (regras acima), `docs/transaction-platform-tag.md` se o vínculo mudar a atribuição.

## Pendências / bloqueios

- Contrato da API de terminais da DOM (endpoints, campos obrigatórios: serial, estabelecimento/documento, taxas,
  ativar/desativar, consulta; autenticação) — não existe neste repositório nem em `DOM_SYNC_SETUP.md`. Sem isso a Fase 3
  não deve ser implementada. As fases 1, 2, 4 e 5 podem seguir com adapter "noop/manual" atrás da porta.
- Decidir se o pedido do dono exige aprovação sempre (assumido: sim) ou se plataformas confiáveis auto-aprovam.
