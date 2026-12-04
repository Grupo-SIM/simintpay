---
id: admin-aprovar-reprovar-conta
titulo: Aprovar ou reprovar solicitação de cadastro (leads) no painel admin
persona: atendente-admin
visibilidade: interno
area: admin/contas
palavras_chave:
  [
    lead,
    solicitação de cadastro,
    aprovar conta,
    rejeitar conta,
    reprovar,
    pendente,
    rejeitado,
    e-mail de boas-vindas,
    vinculado,
  ]
fontes:
  - frontend/src/app/(dashboard)/admin/contas/_components/UsuariosTab.tsx
  - frontend/src/app/(dashboard)/admin/contas/page.tsx
  - backend/src/application/use-cases/admin/approve-lead.use-case.ts
  - backend/src/application/use-cases/admin/reject-lead.use-case.ts
  - backend/src/presentation/controllers/admin.controller.ts
---

# Aprovar ou reprovar solicitação de cadastro (lead)

**Objetivo**
Decidir sobre pedidos de abertura de conta feitos por novos clientes. Aprovar cria a conta (com carteira zerada) e envia e-mail de boas-vindas; reprovar encerra o pedido com um motivo.

**Pré-requisitos**

- Usuário logado com papel ADMIN (quem não é admin é redirecionado para `/painel`).
- Rota do painel: `/admin/contas` (título "Contas"). A rota antiga `/admin/usuarios` redireciona para `/admin/contas?tab=usuarios`.

## Passo a passo

1. Abra `/admin/contas`.
2. Use o filtro de solicitação (campo com placeholder "Solicitação"): opções incluem "Padrão" (pendentes) e "Rejeitados". A busca aceita "Nome, CPF ou e-mail...". Há também filtro de plataforma ("Todas as plataformas") e os botões "Atualizar" e "Exportar CSV".
3. Na linha do lead com status "Pendente", use os botões de ícone "Aprovar" ou "Rejeitar" (coluna "Ações").
4. Aprovar: a API `POST /admin/leads/:id/approve` cria o usuário, a carteira zerada e envia e-mail de boas-vindas (link de login do sistema). Toast: "Solicitação aprovada".
5. Rejeitar: a API `POST /admin/leads/:id/reject` recebe o motivo (`reason`). Toast: "Solicitação rejeitada".
6. Para limpar o histórico existe `DELETE /admin/leads` (apenas leads aprovados ou rejeitados).

## Resultado/estados

- Status do lead: `PENDING` ("Pendente"), `APPROVED`, `REJECTED` ("Rejeitado").
- Coluna "Vinculado" indica se o lead tem conta ativa na SimIntPay.
- Aprovado: o cliente passa a conseguir entrar com o e-mail cadastrado. Se o lead veio por indicação (`referredByCode`) e o código bate com um afiliado, a indicação é registrada; se não bater, é ignorada sem erro.
- O e-mail de boas-vindas é enviado fora da transação: se falhar, a conta continua criada.

## Regras e limites

- Só leads `PENDING` podem ser aprovados/rejeitados.
- Editar dados de um lead ("Editar lead": Nome, CPF/CNPJ, Conta Simintpay vinculada) exige admin master.
- O que o cliente vê: antes da aprovação não consegue acessar o painel; depois, acessa e define/recebe sua senha conforme o e-mail.
- O atendente pode aprovar/rejeitar apenas se for admin. Um chatbot nunca executa essa ação.

## Erros e mensagens comuns

- "Lead não encontrado" (404) -> id inexistente ou já excluído -> atualizar a lista.
- "Lead não está pendente" (409) -> já foi aprovado/rejeitado por outro admin -> clicar em "Atualizar".
- "Já existe um usuário com este e-mail" (409) -> há conta com esse e-mail -> verificar a conta existente em `/admin/contas` (aba de contas); se for o mesmo cliente, orientar login/recuperação de senha.
- Toast "Erro ao aprovar" / "Erro ao rejeitar" com "Tente novamente." -> falha temporária -> tentar de novo; persistindo, escalar.

## Perguntas frequentes

1. **Quanto tempo leva a aprovação?** Não há prazo no sistema; depende de um admin agir. Não prometer prazo.
2. **O cliente não recebeu o e-mail de boas-vindas.** A conta pode existir mesmo assim; conferir spam e se o e-mail do cadastro está correto; o admin pode confirmar a existência da conta na lista.
3. **Posso desfazer uma rejeição?** Não há botão de desfazer na tela; o cliente pode precisar fazer novo cadastro (ver Lacunas).
4. **O que significa "Vinculado"?** Que o lead possui conta ativa na SimIntPay.
5. **Aprovação cria saldo?** Não; a carteira nasce zerada.
6. **Por que não vejo a opção "Editar lead"?** Exige admin master.

## Quando escalar

- Falha repetida ao aprovar/rejeitar, conta duplicada com dados divergentes, pedido de reversão de rejeição, ou suspeita de fraude: encaminhar para engenharia/admin master.

## Lacunas/incertezas

- Não há, no código lido, rota para reabrir um lead rejeitado.
- Texto exato do e-mail de boas-vindas não foi verificado.
