# 0029 — Maquinetas por plataforma: registro central de seriais

Status: código completo (fases 1, 2, 4, 5 e 6), arquivado como code-complete. Branch `feat/machine-registry`, ainda não integrada. Pendências operacionais abaixo seguem em aberto (não concluídas).

## Escopo real

O sócio compra maquinetas e as entrega a clientes (plataformas). O fluxo só **associa o serial da maquineta a uma
plataforma** para atribuir as vendas físicas, tudo centralizado na SimIntPay. Hoje só a Renovada usa maquineta.

## Descoberta (consulta real à API da DOM, somente leitura)

- A listagem `GET /transactions` não traz `serial_number`; o detalhe traz, mas com texto genérico ("Pagamento
  referente à transação realizada em ponto de venda físico."). **A DOM não expõe o serial do terminal** e a API pública
  não tem endpoint de terminal (índice de `dom-pagamentos.readme.io/llms.txt` conferido).
- O webhook `CHARGE-*` documenta `serial_number` real (ex. `2BG55VCAV8`): é o caminho principal de atribuição, por serial.
  O sync periódico (sem serial) é rede de segurança e cai no CNPJ (`MACHINE_DOCUMENTS`).
- Ressalva: a DOM pode enviar o serial genérico; antes de depender só do webhook, medir em `WebhookEvent` reais a taxa
  de vendas físicas com serial válido.

## Decisões

- **Sem provisionamento.** Removida a antiga Fase 3 (adapter de adquirente, estados `REQUESTED/PROVISIONING/ACTIVE/FAILED`,
  fila de pedidos do dono): a DOM não tem API de terminal, então não há o que provisionar. O registro é só associação.
- Estados: `AVAILABLE` (estoque), `ASSIGNED`, `RETIRED`. Serial único globalmente (maiúsculas, trim).
- Escrita em transação serializável, revalida plataforma ativa e dono ativo/não expurgado, versão otimista (409),
  reatribuição exige `reassign: true`, evento append-only por mudança.
- Sem retroatividade: mudar dono não altera transações já sincronizadas.
- Leitor único (`platform-machine-registry.ts`, cache de 30 s, renovado ao escrever) usado por webhook e sync. A
  tabela é a única fonte de seriais (o fallback `MACHINE_SERIALS` foi removido).
- Taxas continuam vindo de `/admin/taxas` por tag.

## Fases

- [x] **Fase 1 — Modelo e domínio.** `PlatformMachine`/`PlatformMachineEvent`, migração
      `20261204200000_platform_machine_registry`, `PlatformMachineService`.
- [x] **Fase 2 — Webhook e sync leem a tabela.** `resolveMachineOwner`/`machinePlatforms`; backfill único de
      `MACHINE_SERIALS` para a tabela, já executado pelo usuário; script, chave e fallback removidos.
- [x] **Fase 4 — API.** Admin `/admin/maquinetas/registro` (lista, cadastrar, atribuir, liberar, aposentar, eventos) e
      dono `GET /platforms/:tag/finance/machines/serials`. Testes de integração em
      `backend/tests/platform-machine-registry.integration.test.ts` (`MACHINE_TEST_DATABASE_URL`, banco local).
- [x] **Fase 5 — Interface.** Admin `/admin/maquinetas` (tabela, filtros, busca, paginação, cadastrar, atribuir/reatribuir
      com confirmação explícita e `reassign: true`, liberar, aposentar, histórico; `version` enviada; 409 mostra a mensagem
      do backend) e seriais da plataforma (somente leitura) em `/maquinetas`, que é a tela da Renovada (tag fixa
      `RENOVADA`). O frontend não tem i18n: textos em pt-BR fixos como nas telas vizinhas, status/eventos mapeados para
      rótulos (nunca o valor cru). Validada com dados mockados (sem backend): screenshots da lista, reatribuição, histórico
      e seriais do dono.
- [x] **Fase 6 — Docs.** `docs/business-rules.md`.

## Pendências

- [x] Backfill de `MACHINE_SERIALS` para a tabela executado pelo usuário.
- [x] Removidos `MACHINE_SERIALS` de `PLATFORM_INTEGRATION_KEYS`/valores públicos, o fallback do leitor e o script de backfill.
- [ ] Medir a taxa de vendas físicas com serial válido nos webhooks reais (a DOM pode enviar texto genérico). Consulta
      SQL somente leitura para o usuário rodar (`WebhookEvent.payload` guarda o corpo do webhook; confirmar com um `SELECT payload ... LIMIT 1` que `data.type` e `data.serial_number` existem):

  ```sql
  SELECT
    COUNT(*) AS total,
    COUNT(*) FILTER (WHERE payload->'data'->>'serial_number' ~ '^[A-Za-z0-9]{6,20}$') AS serial_token,
    COUNT(*) FILTER (WHERE payload->'data'->>'serial_number' IS NULL
      OR payload->'data'->>'serial_number' !~ '^[A-Za-z0-9]{6,20}$') AS serial_generico_ou_ausente
  FROM "WebhookEvent"
  WHERE source = 'dom-webhook-direct'
    AND "eventType" LIKE 'CHARGE-%'
    AND payload->'data'->>'type' = 'physical';
  ```

- [ ] Confirmar que não há webhook externo Frendz apontando ao serviço antes de aplicar a migração de remoção da Frendz.
- [ ] Validação visual com backend real (feita só com mocks) e aprovação do desenvolvedor.
