---
id: admin-cobrancas
titulo: Cobranças administrativas (gerar a pagar, debitar do saldo, histórico)
persona: atendente-admin
visibilidade: interno
area: admin/cobrancas
palavras_chave:
  [
    cobrança,
    nova cobrança,
    debitar do saldo,
    cobrança a pagar,
    vencimento,
    histórico de cobranças,
    cancelar cobrança,
    saldo negativo,
    link de pagamento,
  ]
fontes:
  - frontend/src/app/(dashboard)/admin/cobrancas/page.tsx
  - frontend/src/app/(dashboard)/admin/contas/_components/charges/ChargeHistory.tsx
  - frontend/src/app/(dashboard)/admin/contas/_components/charges/NewChargeForm.tsx
  - backend/src/presentation/controllers/admin.controller.ts
---

# Cobranças administrativas

**Objetivo**
O admin master lança cobranças para clientes SimIntPay: ou uma cobrança **a pagar** (gera link de pagamento PIX/cartão) ou um **débito imediato do saldo**.

**Pré-requisitos**

- Papel ADMIN. Rota `/admin/cobrancas` (título "Cobranças": "Histórico de todas as cobranças lançadas e criação para todos os clientes ou um específico.").

## Passo a passo

1. Clique em "Nova cobrança".
2. "Destinatário": "Todos os clientes" ou "Cliente específico" (campo "Cliente", "Selecione um cliente", busca por nome ou e-mail).
3. Tipo: "Gerar cobrança a pagar" ou "Debitar do saldo".
4. Preencha o valor, a "Descrição" (ex.: "Mensalidade de outubro") e, para cobrança a pagar, o "Vencimento".
5. Cobrança a pagar: botão de criar. API `POST /admin/cobrancas/gerar`; cria um link de pagamento (checkout) por cliente, dono = master, plataforma SIMINTPAY. Toast "Cobrança gerada" e "Link disponível no histórico."
6. Débito: o botão muda para "Revisar débito" e depois "Aplicar débito" com confirmação "Débito imediato e sem desfazer. Confirmar?" -> "Confirmar débito". API `POST /admin/cobrancas/debitar`. Toast "Débito aplicado".
7. Histórico (`GET /admin/cobrancas`): filtros "Cliente" (Buscar por nome ou e-mail), status (Pendente, Vencida, Paga, Cancelada, "Aplicada (débito)"), "Data inicial", "Data final". Colunas: Cliente, Data / vencimento, Descrição, valor, "Modo / status". Ações: copiar link ("Link copiado"), marcar paga, "Cancelar cobrança" ("Cancelar esta cobrança definitivamente?").
8. Marcar/cancelar: `POST /admin/cobrancas/:id/status` com `{ status: 'PAID' | 'CANCELED' }` ("Cobrança atualizada").

## Resultado/estados

- Modos: "A pagar" (`PAYABLE`) e "Débito" (`DEBIT`). Status: Pendente, Vencida, Paga, Cancelada, Aplicada.
- Débito pode deixar a conta com saldo negativo ("Conta ficará com saldo negativo."; "Contas podem ficar com saldo negativo.") e não é desfeito automaticamente.
- O cliente vê a cobrança a pagar na sua área e paga pelo link; no débito vê o lançamento no extrato.

## Regras e limites

- Débito é imediato e sem estorno automático; conferir antes de confirmar.
- Cobrança a pagar exige data de vencimento.
- A cobrança de BETAI usa o mesmo cadastro de cobranças PAYABLE (ver integrações).

## Erros e mensagens comuns

- "Nenhum item de cobrança válido." (400) -> destinatários vazios/inválidos.
- "Informe a data de vencimento da cobrança." (400) -> faltou vencimento.
- "Status inválido (use PAID ou CANCELED)." (400).
- "Carteira não encontrada" (por cliente, no débito) -> cliente sem carteira; resultado traz o erro por item ("Débito não aplicado.").
- "Conta indisponível para cobrança." -> conta do cliente inválida.
- Toast "Erro ao cobrar", "Erro ao atualizar" -> falha temporária.

## Perguntas frequentes

1. **O cliente reclama de um débito.** Confirmar no histórico (modo "Débito"); reverter só por lançamento manual feito por admin master/engenharia.
2. **Posso cobrar todos de uma vez?** Sim, "Todos os clientes"; use com cautela.
3. **Link expirou.** Cancelar e gerar nova cobrança.
4. **Cobrança paga manualmente?** Marcar como paga no histórico.
5. **Débito pode ser parcelado?** Não há essa opção.

## Quando escalar

- Estorno de débito, valores em massa errados, link que não abre ou pagamento não refletido: engenharia/admin master.

## Lacunas/incertezas

- Não há rota de estorno de débito no código lido.
