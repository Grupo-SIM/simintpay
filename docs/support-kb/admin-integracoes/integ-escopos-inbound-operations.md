---
id: integ-escopos-inbound-operations
titulo: Escopos do token de integração (INBOUND_OPERATIONS) e erro 403 de permissão
persona: integrador
visibilidade: integrador
area: integracoes/credenciais
palavras_chave:
  [
    INBOUND_OPERATIONS,
    escopos,
    payments:create,
    finance:withdraw,
    links:write,
    events:read,
    vouchers:write,
    subscriptions:write,
    ledger:write,
    sync:run,
    403,
    Credencial sem permissão para operação,
  ]
fontes:
  - backend/src/modules/platform-integrations/platform-integration-keys.ts
  - backend/src/modules/platform-core/platform-context.service.ts
  - docs/business-rules.md
  - docs/guides/delivery-canonical-integration.md
---

# Escopos do token de integração

**Objetivo**
Explicar quais operações o `INBOUND_TOKEN` pode executar e como resolver `403 Credencial sem permissão para operação`.

**Pré-requisitos**

- Token de integração válido (ver `integ-criar-plataforma-e-tokens`).

## Passo a passo

1. Identifique a operação que falhou (ex.: `POST /platforms/:tag/payments` exige `payments:create`).
2. Consulte o valor atual de `INBOUND_OPERATIONS` em "Configurações" da plataforma.
3. Se faltar o escopo, peça ao administrador para incluí-lo (somente admin altera `INBOUND_OPERATIONS`).

## Resultado/estados

- **Sem `INBOUND_OPERATIONS` configurado**, valem os escopos padrão: `affiliates:read`, `events:read`, `finance:read`, `finance:withdraw`, `links:read`, `links:write`, `payments:create`, `payments:read`, `pixels:read`, `subscriptions:read`, `subscriptions:write`, `vouchers:read`, `vouchers:write`.
- **Com `INBOUND_OPERATIONS` configurado**, a lista (separada por vírgulas) **substitui** os padrões; lista vazia = nenhum escopo.
- Escopos adicionais citados nas regras: `catalog:read`, `catalog:write` (produtos, ofertas e afiliação em nome dos vendedores da plataforma; já liberados para a EBOOK por migration), `billing:read`, `billing:write` (BETAI/Ebook), `ledger:write` (importar lançamentos, exige vínculo explícito), `sync:run` (sincronizar/reconciliar), `mail:send` (e-mail VM Atlas), `reports:read` (simulação de preço), `customers:manage`, `cards:tokenize`, `payments:allocate`, `merchants:manage` (credencial delegada Delivery).
- Rotas de manutenção (`maintenance:*`) e `ledger:write` exigem **sessão de admin**, nunca token de integração.

## Regras e limites

- Nenhum corpo de requisição substitui o contexto autenticado (dono, plataforma, adquirente vêm da credencial).
- Permissões legadas não são herdadas pelas APIs canônicas: escopos novos devem ser cadastrados explicitamente.
- Token delegado do Delivery só acessa a própria empresa.

## Erros e mensagens comuns

- 403 "Credencial sem permissão para operação" -> escopo ausente -> pedir ao admin.
- 403 "Exige administrador" -> operação `maintenance:*`/`ledger:write` com usuário não admin.
- 401 "Credencial inválida para comerciante" (Delivery) -> token de outra empresa/plataforma/perfil.
- 401 "Comerciante inativo".

## Perguntas frequentes

1. **Criei a plataforma e não consigo criar links.** Verifique se `links:write` está em `INBOUND_OPERATIONS`.
2. **Posso restringir meu token?** Pedir ao admin uma lista menor.
3. **Por que 403 em saques?** Falta `finance:withdraw`.
4. **Token pode importar lançamentos?** Só com `ledger:write` e vínculo explícito (admin).
5. **Os padrões mudam sozinhos?** Não; mudaram apenas no código; configure explicitamente se precisa estabilidade.

## Quando escalar

- Solicitação de inclusão de escopo (só admin), comportamento inesperado de permissões: engenharia/admin.

## Lacunas/incertezas

- Lista completa de todos os escopos existentes não foi enumerada; as rotas declaram o escopo via metadado `platform-operation`.
