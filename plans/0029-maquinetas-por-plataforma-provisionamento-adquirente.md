# 0029 — Maquinetas por plataforma: associação centralizada na SimIntPay

Status: replanejado em 2026-12-04 (ver "Descoberta"). Substitui a premissa de provisionamento automático na DOM.

## Escopo real

O sócio compra maquinetas e as entrega a clientes (plataformas). O fluxo só **associa o código da maquineta a uma
plataforma** para atribuir as vendas que chegam, tudo centralizado na SimIntPay. Não há configuração na adquirente:
a API pública da DOM não tem endpoint de terminal (índice completo de `dom-pagamentos.readme.io/llms.txt` conferido).
Hoje só a Renovada usa maquineta; `admin-renovada12` (`/admin/machines`) apenas lista o que a SimIntPay entrega, então
a lógica já está aqui e nada precisa ser portado.

## Descoberta (consulta real à API da DOM, somente leitura, 20 dias)

- A **listagem** `GET /transactions` não traz `serial_number`; vendas físicas têm `type_operation = fisical`.
- O **detalhe** `GET /transactions/:id` traz `serial_number`, mas com o texto genérico "Pagamento referente à transação
  realizada em ponto de venda físico." — **a DOM não expõe o serial do terminal**.
- O **webhook** `CHARGE-*` documenta `type = physical` e `serial_number` com serial real (exemplo `2BG55VCAV8`), e
  `process-dom-webhook.use-case.ts` (`detectSerial`/`handleMachineSync`) já atribui a venda pelo serial. Ou seja, o
  caminho principal é o webhook, por **serial**. O sync periódico (listagem, sem serial) é só rede de segurança e cai no
  CNPJ (`customer_document`) ou nome genérico.
- Ressalva: no único detalhe consultado o `serial_number` veio com o texto genérico acima, então o serial pode faltar em
  algumas vendas. Antes da Fase 2, medir em webhooks reais (`WebhookEvent`, banco local/cópia) a taxa de vendas físicas
  com serial válido.
- Hoje o serial vem de `MACHINE_SERIALS` (texto separado por vírgula) em `PlatformIntegration`, lido em dois lugares
  (webhook e sync). O fluxo troca isso por tabela com um único leitor.

## Decisão

Chave de atribuição = **serial** (webhook) com **CNPJ** como fallback do sync. Dono único por serial.

## (Versão anterior, a revisar após decisão sobre a chave de atribuição)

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
