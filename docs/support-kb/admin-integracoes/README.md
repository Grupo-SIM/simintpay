---
id: readme-admin-integracoes
titulo: Índice - Admin e integrações (base de suporte SimIntPay)
persona: todos
visibilidade: interno
area: geral
palavras_chave: [índice, admin, integrações, API, webhooks]
fontes:
  - docs/business-rules.md
---

# Admin e integrações - índice

Material para atendentes/admins (`visibilidade: interno`) e integradores (`visibilidade: integrador`). Leia primeiro `politica-do-bot.md`.

## Gerais

- `politica-do-bot.md` - limites do chatbot (dados sensíveis, promessas, escalonamento).
- `glossario.md` - termos do domínio em linguagem simples.

## Fluxos admin (interno)

- `admin-aprovar-reprovar-conta.md` - leads: aprovar/rejeitar cadastro.
- `admin-criar-conta.md` - criar conta direta (CPF/CNPJ).
- `admin-gerenciar-usuarios.md` - inativar, reativar, excluir, acessar como, carteira, CSV.
- `admin-aprovar-rejeitar-saques.md` - Confirmar/Negar saques, comprovantes.
- `admin-taxas-politica-financeira.md` - taxas, taxa alvo, cashback DOM, saque, "Usar globais".
- `admin-cobrancas.md` - cobranças a pagar e débito do saldo.
- `admin-estornos.md` - estorno total/parcial.
- `admin-plataformas-donos.md` - criar/transferir/desativar plataformas.
- `admin-suporte-pagina.md` - página interna /admin/suporte.
- `integ-transacoes-e-tag-plataforma.md` - listagem de transações, tag, relatórios, transferência.
- `integ-dom-adquirente.md` - DOM: credencial, taxas, polling, webhooks.
- `integ-coproducao-afiliados.md` - coprodução e afiliados.

## Integrações para desenvolvedores (integrador)

- `integ-criar-plataforma-e-tokens.md` - tokens, rotação, WEBHOOK_URL.
- `integ-escopos-inbound-operations.md` - escopos e erro 403.
- `integ-api-pagamentos-plataforma.md` - POST /platforms/:tag/payments.
- `integ-idempotencia-e-erros.md` - códigos de erro (PAYMENT_PROCESSING, LEDGER_REFERENCE_CONFLICT, etc.).
- `integ-webhooks-canonicos.md` - webhooks de entrada e saída assinados.
- `integ-saques-e-saldo-api.md` - saldo e saques via API.
- `integ-links-central-vendas.md` - links, PDFs, event-history.
- `integ-assinaturas-vouchers.md` - planos, vouchers, BETAI, cobrança por quantidade.
- `integ-sim-delivery.md` - Sim Delivery (empresas, credencial delegada, eventos).

## Fontes não usadas como instrução

- `DOM_SYNC_SETUP.md` e `docs/legacy-platform-routes.md` descrevem processos/rotas legadas; usados só como contexto (ver `integ-dom-adquirente.md`).
