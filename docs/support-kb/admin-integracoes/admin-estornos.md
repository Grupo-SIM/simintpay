---
id: admin-estornos
titulo: Estornos (total e parcial) de transações DOM
persona: atendente-admin
visibilidade: interno
area: admin/transacoes
palavras_chave:
  [
    estorno,
    estornar,
    refund,
    estorno parcial,
    refundedAmount,
    chargeback,
    mediação,
    Estornar na adquirente,
    refundable,
    TransactionRefund,
  ]
fontes:
  - docs/business-rules.md
  - docs/guides/admin-dom-transactions-frontend.md
  - backend/src/presentation/controllers/transactions.controller.ts
---

# Estornos de transações

**Objetivo**
Explicar como iniciar e como a SimIntPay processa estornos (totais ou parciais), e o que o cliente vê.

**Pré-requisitos**

- Papel ADMIN. A transação precisa estar `COMPLETED`, ser de adquirente com capacidade de estorno (hoje só DOM) e ter saldo estornável.

## Passo a passo

1. Abra o detalhe da transação (`GET /transacoes/:id`, `id` = UUID interno do ledger; nunca o id da adquirente).
2. Se `refundable` (visível só para admin) for verdadeiro, aparece o botão "Estornar na adquirente".
3. A API é `POST /transacoes/:id/estorno` com `{ amount?, reason? }` — `amount` em reais; se ausente, estorna o saldo restante.
4. A SimIntPay chama `POST /transactions/{id}/refund` da DOM. **A chamada não altera carteira nem status.**
5. A reversão financeira chega depois pelo webhook/sincronização da DOM (mesmo caminho de um estorno feito fora do sistema).

## Resultado/estados

- Estorno parcial: a DOM mantém a transação `paid` e informa o total acumulado (`refunds.total_refunds`, centavos). A venda segue `COMPLETED`; a diferença vira linha de `TransactionRefund` (idempotente). Cliente vê `refundedAmount`/`refundedNetAmount` e, no detalhe, `refund.remainingAmount`.
- Débito na carteira do dono é proporcional ao bruto devolvido e segue o crédito efetivamente registrado. Comissões de afiliado e alocações de coprodução/margem são revertidas na mesma proporção.
- Estorno total: status `REFUNDED`; reverte só o que falta.
- Estorno acima do valor da venda é recusado e nada é debitado.
- Carteira zerada: estorno é gravado sem débito próprio; a obrigação não é eliminada por saque anterior.

## Regras e limites

- Só a DOM é suportada. Valor acima do saldo estornável é recusado.
- Relatórios: valor de estorno = líquido das linhas `REFUNDED`/`CHARGEBACK` + `refundedNetAmount` das parcialmente estornadas.
- Em alocação `LOCKED` (mediação), o débito também libera a reserva.
- Proporção do líquido e retenção de MDR no estorno ainda não foram confirmadas com a DOM.
- O dono nunca vê custo da adquirente nem margem.

## Erros e mensagens comuns

- Estorno recusado por saldo/valor -> pedir valor menor ou igual ao restante.
- Transação não `COMPLETED` -> não é estornável (mediação/pendente seguem fluxo próprio).
- Estorno automático de pagamentos Delivery: indisponível enquanto a operação real da adquirente não existir; Delivery usa alternativa manual.
- Estorno aparece na DOM mas não na carteira -> aguardar webhook/sincronização; persistindo, escalar.

## Perguntas frequentes

1. **Estornei e o saldo do cliente não mudou.** A mudança chega por webhook/sync da DOM; aguardar e conferir.
2. **Dá para estornar parte?** Sim, informe `amount`.
3. **Estorno devolve a taxa?** Não confirmado com a DOM; não prometer.
4. **Cliente pede estorno de venda de terceiro.** O comprador solicita ao vendedor/plataforma; a SimIntPay não estorna sem admin.
5. **E chargeback?** Segue status `CHARGEBACK`/mediação; reverte pelos valores originais.

## Quando escalar

- Estorno que não reflete após horas, valor divergente, formato de `amount` (reais vs. centavos na DOM ainda não confirmado em sandbox): engenharia.

## Lacunas/incertezas

- Formato do `amount` aceito pela DOM no refund não confirmado em sandbox (conforme docs).
