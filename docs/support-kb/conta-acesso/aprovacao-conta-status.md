---
id: aprovacao-conta-status
titulo: Aprovação da conta e status (pendente, aprovada, recusada)
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    aprovação de conta,
    minha conta foi aprovada,
    conta pendente,
    KYC,
    verificação,
    documentos,
    análise de cadastro,
    conta recusada,
    conta precisa estar aprovada,
    conta inativa,
    quando libera,
    status da conta,
  ]
fontes:
  - backend/src/application/use-cases/admin/approve-lead.use-case.ts
  - backend/src/application/use-cases/admin/reject-lead.use-case.ts
  - backend/src/infrastructure/security/guards/jwt-auth.guard.ts
  - backend/src/infrastructure/security/strategies/jwt.strategy.ts
  - frontend/src/hooks/use-current-user.ts
  - frontend/src/components/layout/navbar.tsx
  - frontend/src/lib/dashboard-access.ts
---

# Aprovação da conta e status

## Objetivo

Explicar como a conta é aprovada pela equipe SimIntPay e o que o usuário consegue (ou não) fazer em cada situação.

## Pré-requisitos

Ter enviado a solicitação de cadastro (ver fluxo de cadastro).

## Passo a passo

1. Você envia a solicitação em `/cadastro`.
2. A equipe SimIntPay (administradores) analisa na área administrativa. Você não executa nenhuma ação nessa etapa.
3. Se aprovada: o sistema cria sua conta, sua carteira e envia um e-mail de boas-vindas com **senha temporária** e link de login.
4. Entre em `/login` com o e-mail e a senha temporária e troque a senha em **Configurações** (menu lateral) > "Alterar Senha".
5. Se tiver CPF/CNPJ pendente, cadastre-o em Configurações > "Dados da Conta".

## Resultado/estados

Status do cliente: `PENDING` (pendente), `APPROVED` (aprovado), `REJECTED` (recusado).

- **Solicitação pendente** (antes de existir conta): você ainda não consegue entrar, pois não há login criado.
- **Conta aprovada**: uso completo do painel de vendedor; o menu de usuário no topo (nome, e-mail, "Sair") aparece apenas para clientes aprovados. Contas criadas pela aprovação de solicitação já nascem aprovadas.
- **Pendente/recusada/sem status em conta existente**: o servidor bloqueia criação e uso de planos, links de pagamento, links de assinatura, boletos, Pix de plano e notificações com a mensagem "Conta precisa estar aprovada".
- **Conta inativa**: acesso negado com "Conta inativa" (conta desativada pela administração).
- **Solicitação recusada**: a equipe pode recusar informando um motivo; só solicitações pendentes podem ser aprovadas ou recusadas.

## Regras e limites

- Aprovação é manual; não há aprovação automática.
- Não existe, no painel do vendedor, tela de envio de documentos para KYC; a análise usa os dados do cadastro.
- Documento (CPF/CNPJ) do cadastro vira o documento da conta e não pode ser alterado depois pelo usuário.
- Link de afiliado usado no cadastro é vinculado automaticamente na aprovação.
- A conta é vinculada a dados externos de plataformas pelo CPF/CNPJ informado.

## Erros e mensagens comuns

- "Conta precisa estar aprovada" -> status não é aprovado -> aguardar aprovação ou falar com suporte.
- "Conta inativa" -> conta desativada -> suporte.
- "Credenciais inválidas" no login logo após o cadastro -> conta ainda não foi aprovada/criada ou senha errada -> aguardar e-mail de aprovação.
- "Já existe um usuário com este e-mail" (equipe, ao aprovar) -> já havia conta com esse e-mail.

## Perguntas frequentes

**Minha conta já foi aprovada?** Se você recebeu o e-mail de boas-vindas com a senha temporária, sim. Tente entrar em `/login`.

**Por que não consigo entrar logo após me cadastrar?** O cadastro é uma solicitação; o login só existe depois da aprovação.

**Preciso mandar documentos para ser aprovado?** O sistema não tem upload de documentos para o vendedor. Se a equipe pedir algo, será por contato direto.

**Minha conta foi recusada, posso tentar de novo?** Depende da análise e do conflito de e-mail/CPF/CNPJ; escale ao suporte.

**Apareceu "Conta precisa estar aprovada".** Sua conta não está com status aprovado; procure o suporte.

**Perdi o e-mail com a senha temporária.** Use "Esqueceu a senha?" no login.

## Quando escalar para humano

- Cadastro enviado há dias sem resposta.
- "Conta precisa estar aprovada" ou "Conta inativa" em conta que deveria estar ativa.
- Pedido de revisão de recusa.

## Lacunas/incertezas

- Critérios de aprovação, prazo e canal de aviso de recusa não constam no código.
- Não foi encontrada tela de KYC/upload de documentos para o vendedor; confirmar se há processo externo.
