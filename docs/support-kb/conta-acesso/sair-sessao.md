---
id: sair-sessao
titulo: Sair da conta (logout) e duração da sessão
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    sair,
    logout,
    deslogar,
    encerrar sessão,
    sessão expirada,
    fui deslogado,
    menu do usuário,
    trocar de conta,
  ]
fontes:
  - frontend/src/components/layout/navbar.tsx
  - frontend/src/lib/auth.ts
  - frontend/src/app/(dashboard)/DashboardShell.tsx
  - backend/src/presentation/controllers/auth.controller.ts
---

# Sair da conta e sessão

## Objetivo

Encerrar a sessão com segurança e entender quando o painel pede login de novo.

## Pré-requisitos

Estar logado como cliente aprovado (o menu do usuário aparece para clientes aprovados).

## Passo a passo

1. No topo à direita, clique no seu nome/e-mail (menu do usuário).
2. Clique em **Sair** (mostra "Saindo…" durante o processo).
3. Você volta para `/login`.

## Resultado/estados

- As notificações de venda do aparelho são removidas antes de sair.
- Sem sessão válida, qualquer página do painel redireciona para `/login`.

## Regras e limites

- Sessão dura cerca de 1 dia no navegador.
- Também há um token de renovação de 7 dias no servidor.
- Se a remoção das notificações falhar, o logout é interrompido: "Não foi possível sair - Tente novamente para remover notificações deste dispositivo antes de sair."

## Erros e mensagens comuns

- "Não foi possível sair" -> falha ao desligar notificações do aparelho -> repetir; se persistir, limpar dados do site.

## Perguntas frequentes

**Onde fica o botão Sair?** No menu do usuário, canto superior direito.

**Por que fui deslogado?** A sessão expira (cerca de 1 dia).

**Posso sair de todos os aparelhos?** Não há essa opção na tela.

**O Sair não funciona.** Tente de novo; se persistir, escale ao suporte.

## Quando escalar para humano

- Suspeita de acesso indevido (pedir troca de senha e verificação).
