---
id: login
titulo: Entrar na conta (login)
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    login,
    entrar,
    acessar painel,
    não consigo entrar,
    credenciais inválidas,
    senha errada,
    sessão expirou,
    mostrar senha,
    painel,
    acesso,
  ]
fontes:
  - frontend/src/app/(auth)/login/page.tsx
  - backend/src/application/use-cases/auth/login.use-case.ts
  - backend/src/presentation/controllers/auth.controller.ts
  - frontend/src/lib/auth.ts
  - frontend/src/app/(dashboard)/DashboardShell.tsx
---

# Entrar na conta

## Objetivo

Acessar o painel da SimIntPay com e-mail e senha.

## Pré-requisitos

Conta aprovada e senha (a temporária recebida por e-mail ou uma já redefinida).

## Passo a passo

Rota: `/login` (título "Entrar na conta").

1. Informe o **E-mail** (campo com exemplo `email@empresa.com`).
2. Informe a **Senha**. O ícone de olho mostra ("Mostrar senha") ou oculta ("Ocultar senha") o texto.
3. Clique em **Entrar**.
4. Você é levado ao `/painel` (ou à página que tentou abrir antes, quando o endereço tinha `?next=`).
   Links na tela: "Esqueceu a senha?" (vai a `/esqueci-senha`) e "Cadastre-se aqui" (vai a `/cadastro`).

## Resultado/estados

- Sucesso: sessão iniciada e redirecionamento ao painel.
- A sessão dura 1 dia no navegador (cookie de acesso); depois disso o painel redireciona de volta para `/login`.
- Ao entrar com outra conta no mesmo navegador, as notificações de venda da conta anterior são desligadas naquele aparelho.

## Regras e limites

- Campos obrigatórios: e-mail e senha.
- O sistema não informa se o erro foi no e-mail ou na senha (mesma mensagem).
- Contas desativadas não entram.

## Erros e mensagens comuns

- "Informe seu e-mail" / "Informe sua senha" -> campo vazio.
- Toast "Não foi possível entrar" com "Credenciais inválidas" -> e-mail ou senha incorretos, ou conta ainda não criada -> confira digitação, use "Esqueceu a senha?".
- Toast "Não foi possível entrar" com "Conta inativa" -> conta desativada -> suporte.
- Toast "Erro inesperado: Tente novamente em instantes." -> falha de rede/servidor.
- Volta sozinho para o login -> sessão expirou (1 dia) -> entre novamente.

## Perguntas frequentes

**Não consigo entrar, o que faço?** Confira e-mail e senha (use o olho para ver o que digitou). Se não lembrar, use "Esqueceu a senha?".

**Esqueci minha senha.** Veja o fluxo de recuperação: `/esqueci-senha`.

**Qual é minha senha inicial?** A temporária enviada por e-mail após a aprovação.

**Fui deslogado sozinho.** A sessão expira após cerca de 1 dia; faça login de novo.

**Posso entrar em duas contas?** Uma por vez no mesmo navegador; ao entrar em outra, a anterior é encerrada.

**Ainda não tenho conta.** Clique em "Cadastre-se aqui" e solicite acesso.

## Quando escalar para humano

- "Conta inativa".
- Credenciais corretas mas recusadas repetidamente após redefinir a senha.
- Suspeita de acesso indevido.
