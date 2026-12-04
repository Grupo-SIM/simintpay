---
id: alterar-senha-logado
titulo: Alterar senha dentro da conta
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    alterar senha,
    trocar senha,
    mudar senha,
    senha atual incorreta,
    atualizar senha,
    segurança da conta,
    senha forte,
  ]
fontes:
  - frontend/src/app/(dashboard)/configuracoes/perfil/page.tsx
  - backend/src/presentation/controllers/settings.controller.ts
  - backend/src/application/use-cases/settings/change-password.use-case.ts
  - backend/src/application/dtos/settings/change-password.dto.ts
---

# Alterar senha dentro da conta

## Objetivo

Trocar a senha conhecendo a senha atual.

## Pré-requisitos

Estar logado.

## Passo a passo

Rota: `/configuracoes/perfil` (menu lateral **Configurações**; `/configuracoes/meu-perfil` redireciona para ela).

1. Role até o cartão **Alterar Senha**.
2. Preencha **Senha Atual**, **Nova Senha** e **Confirmar Nova Senha**.
3. Clique em **Atualizar Senha**.
4. Toast "Senha alterada - Sua senha foi atualizada com sucesso." e os campos são limpos.

## Resultado/estados

Senha trocada imediatamente; na próxima entrada use a nova.

## Regras e limites

- Nova senha com no mínimo 6 caracteres (recomendação na tela: senha forte).
- Nova senha e confirmação devem ser iguais.
- Senha atual deve estar correta.

## Erros e mensagens comuns

- "As senhas não coincidem." -> nova senha e confirmação diferentes.
- "A nova senha deve ter pelo menos 6 caracteres." -> senha curta.
- "Senha atual incorreta" -> senha atual errada -> se não lembrar, saia e use "Esqueceu a senha?".
- "Erro ao alterar senha." -> falha genérica; tente de novo.

## Perguntas frequentes

**Onde troco minha senha?** Configurações > Alterar Senha.

**Digo que a senha atual está incorreta, mas é a que recebi por e-mail.** Confira se copiou sem espaços. Se persistir, use a recuperação por e-mail.

**Preciso trocar a senha temporária?** É recomendado trocar no primeiro acesso.

**Qual o tamanho mínimo?** 6 caracteres.

**Quero mudar o e-mail de login.** Não é possível pela tela; veja o fluxo de dados da conta.

## Quando escalar para humano

- Suspeita de que alguém alterou a senha sem autorização.
- Não consegue recuperar acesso por e-mail.
