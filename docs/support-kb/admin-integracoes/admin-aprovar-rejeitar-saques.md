---
id: admin-aprovar-rejeitar-saques
titulo: Aprovar ou negar saques de clientes (admin)
persona: atendente-admin
visibilidade: interno
area: admin/saques
palavras_chave:
  [
    saque,
    aprovar saque,
    negar saque,
    rejeitar,
    comprovante,
    nota fiscal,
    chave PIX,
    saldo restante,
    saques de adquirente,
    visibilidade do comprovante,
    taxa de saque,
  ]
fontes:
  - frontend/src/app/(dashboard)/admin/saques/page.tsx
  - frontend/src/features/saques/components/AdminActionsModal.tsx
  - backend/src/application/use-cases/admin/approve-withdrawal.use-case.ts
  - backend/src/application/use-cases/admin/reject-withdrawal.use-case.ts
  - backend/src/presentation/controllers/admin.controller.ts
  - docs/business-rules.md
---

# Aprovar ou negar saques de clientes

**Objetivo**
Processar pedidos de saque (PIX) feitos por clientes: pagar e confirmar (aprovar, com comprovante) ou negar (devolve o saldo reservado).

**Pré-requisitos**

- Papel ADMIN (não admin é redirecionado para `/saques`).
- Rota: `/admin/saques` (título "Saques", subtítulo "Histórico de transferências").

## Passo a passo

1. Abra `/admin/saques`. Filtros: "Data inicial e final:", "Status:" (Todos, Pendente, Aprovado, Recusado) e "Pesquisar:" ("Nome ou email..."). "Limpar filtros" reinicia.
2. Colunas: Data, Nome/Plataforma, Email, Valor solicitado, Valor a receber, Chave PIX, Status, Nota Fiscal, Ações.
3. Para saques aguardando ação, a coluna "Ações" tem **Confirmar** (aprovar) e **Negar**. Saques já resolvidos mostram "Finalizado".
4. Aprovar: modal "Aprovar saque" mostra "A pagar (Líquido)", "Total retirado da carteira", nome/e-mail, "Chave PIX" e "Saldo restante na conta". Anexe o "Comprovante de Pagamento" (imagem ou PDF; opcional na API) e clique "Aprovar". Toast "Saque aprovado com sucesso". API `POST /admin/saques/:id/aprovar`.
5. Negar: modal "Negar saque": o **motivo é obrigatório** (botão desabilitado sem motivo; "Informe o motivo da rejeição"). Botão "Negar". Toast "Saque rejeitado com sucesso". API `POST /admin/saques/:id/rejeitar` com `{ motivo }`.
6. Comprovante: na coluna "Nota Fiscal" é possível visualizar, baixar, trocar/adicionar comprovante (`PATCH /admin/saques/:id/comprovante`) e alternar a visibilidade para o cliente ("Visível" / "Oculto"; `PATCH /admin/saques/:id/visibilidade`).
7. Botão "Saques de adquirente" abre a lista de saques feitos na adquirente (usada para registrar o custo de saque).

## Resultado/estados

- Aprovar: status vira APPROVED, o saldo é debitado, o bloqueio é liberado e a taxa de saque inteira é lucro SimIntPay (`ADMIN_WITHDRAW_PROFIT_INC`, versão `full_fee_v2`). Mensagem: "Saque aprovado com sucesso e saldo debitado".
- Negar: status REJECTED, saldo reservado desbloqueado. Mensagem: "Saque rejeitado e saldo desbloqueado". Cliente vê o motivo da recusa ("Ver motivo da recusa").
- `saldoRestanteAposSaque` é um retrato do disponível no momento; não muda depois.
- Repetir a ação: "Saque já aprovado" / "Saque já rejeitado" (resposta de sucesso, sem novo efeito).

## Regras e limites

- Só saques PENDING podem ser aprovados ou rejeitados.
- Disponibilidade = max(0, saldo − bloqueado). Um saque pendente por vez por carteira/documento.
- Saque em plataformas canônicas reserva o valor bruto; taxa fixa e percentual vêm da política (maior custo de saque das adquirentes ativas + extra configurado). Saque mínimo e extra são configurados em `/admin/taxas` (seção "Saque").
- Comprovante só aparece para o cliente se estiver "Visível".
- A SimIntPay não paga o PIX pela tela: o admin paga fora e anexa o comprovante.

## Erros e mensagens comuns

- "Saque não encontrado" (404) -> id inválido.
- "Não é possível aprovar um saque com status X" / "Não é possível rejeitar um saque com status X. Somente saques PENDENTES podem ser rejeitados." (400) -> saque já resolvido.
- "Saque alterado por outro administrador." (409) -> outro admin agiu ao mesmo tempo -> recarregar a lista.
- "Carteira (Wallet) não encontrada para este usuário" / "Wallet não encontrada" (404) -> inconsistência de cadastro -> engenharia.
- "Comprovante não encontrado" / "Comprovante não disponível" (404) -> arquivo não existe.
- Toasts "Erro ao aprovar saque", "Erro ao rejeitar saque", "Erro ao alterar visibilidade".

## Perguntas frequentes

1. **Cliente diz que pediu saque e não recebeu.** Confirmar o status em `/admin/saques`; pendente = ainda sem decisão. Não prometer prazo.
2. **Posso aprovar sem comprovante?** A API aceita, mas recomenda-se anexar; o cliente só vê se "Visível".
3. **Neguei sem querer.** Não há desfazer; o cliente precisa pedir novo saque.
4. **De onde vem a taxa?** Política de saque em `/admin/taxas`; o cliente vê "Valor a receber" já líquido.
5. **Por que o saldo restante aparece "—"?** Histórico antigo, importação ou saque recusado: valor nulo.
6. **Existe "aprovar todos"?** Sim, `POST /admin/withdrawals/approve-all` marca pendentes e aprovados como concluídos; é operação em massa, só para admin com cuidado.

## Quando escalar

- Divergência entre saldo e BalanceLog, saque travado, conflito 409 recorrente, erro de comprovante, ou valor/chave PIX suspeitos: engenharia/financeiro.

## Lacunas/incertezas

- Rótulos exatos do tooltip de recusa não foram todos verificados.
- Fluxo "COMPLETED" para saques aprovados é feito por "approve-all"; não há botão individual na tela lida.
