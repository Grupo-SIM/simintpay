# 0029 — Maquinetas por plataforma: registro central de seriais

Status: backend concluído (fases 1, 2 e 4); frontend pendente (fase 5). Branch `feat/machine-registry`, ainda não integrada.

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
- Leitor único (`platform-machine-registry.ts`, cache de 30 s, renovado ao escrever) usado por webhook e sync. Serial
  presente na tabela nunca cai no fallback `MACHINE_SERIALS` (deprecated, só para seriais ainda ausentes).
- Taxas continuam vindo de `/admin/taxas` por tag.

## Fases

- [x] **Fase 1 — Modelo e domínio.** `PlatformMachine`/`PlatformMachineEvent`, migração
      `20261204200000_platform_machine_registry`, `PlatformMachineService`.
- [x] **Fase 2 — Webhook e sync leem a tabela.** `resolveMachineOwner`/`machinePlatforms`; backfill idempotente
      `backend/scripts/backfill-platform-machines.ts` (simulação por padrão, `--apply` grava; **ainda não executado em
      nenhum banco**). Depois do backfill, remover `MACHINE_SERIALS` de `PLATFORM_INTEGRATION_KEYS` e o fallback.
- [x] **Fase 4 — API.** Admin `/admin/maquinetas/registro` (lista, cadastrar, atribuir, liberar, aposentar, eventos) e
      dono `GET /platforms/:tag/finance/machines/serials`. Testes de integração em
      `backend/tests/platform-machine-registry.integration.test.ts` (`MACHINE_TEST_DATABASE_URL`, banco local).
- [ ] **Fase 5 — Interface.** Aba de registro/atribuição em `/admin` e seção "Meus seriais" em `/maquinetas` do dono.
      Chaves i18n em todos os locales; validar com `ui-screenshot-validation`; regenerar o SDK (`backend-endpoint-sdk`).
- [x] **Fase 6 — Docs.** `docs/business-rules.md`.

## Pendências

- Aplicar a migração e rodar o backfill nos ambientes (fora do escopo local; exige autorização).
- Medir a taxa de vendas físicas com serial válido nos webhooks reais.
