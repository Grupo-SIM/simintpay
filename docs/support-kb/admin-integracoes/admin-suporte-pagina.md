---
id: admin-suporte-pagina
titulo: Página admin "Suporte" (/admin/suporte)
persona: atendente-admin
visibilidade: interno
area: admin/suporte
palavras_chave: [suporte, WhatsApp, Rei Julian, contato interno, /admin/suporte]
fontes:
  - frontend/src/app/(dashboard)/admin/suporte/page.tsx
---

# Página admin "Suporte"

**Objetivo**
Dar ao admin um atalho de contato interno por WhatsApp com a equipe de engenharia/operação.

**Pré-requisitos**

- Papel ADMIN (não admin é redirecionado para `/painel`).

## Passo a passo

1. Abra `/admin/suporte` (título "Suporte"; "Chame o Rei Julian no WhatsApp — escolha um dos contatos abaixo.").
2. Escolha "Rei Julian 1" ou "Rei Julian 2": abre o WhatsApp com mensagem pré-preenchida.

## Resultado/estados

- É apenas uma página de contato com animação; não abre chamado, não consulta dados do cliente.

## Regras e limites

- Contato interno: **não** divulgar esses números a clientes finais. O chatbot não deve compartilhar os contatos desta página.

## Erros e mensagens comuns

- Tela "Carregando…" por muito tempo -> sessão/perfil não carregou -> relogar.

## Perguntas frequentes

1. **Esta página é o suporte ao cliente?** Não, é interna para admins.
2. **Cliente pode acessar?** Não, só ADMIN.
3. **Há ticket/protocolo?** Não no código lido.

## Quando escalar

- Qualquer questão de cliente que o atendente não resolva: usar este canal interno.

## Lacunas/incertezas

- Canal oficial de suporte ao cliente final não está definido nestes arquivos.
