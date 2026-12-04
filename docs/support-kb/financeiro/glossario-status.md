---
id: glossario-status
titulo: Glossário de status (transação, saque, estorno, cobrança, participação)
persona: vendedor
area: financeiro
palavras_chave:
  - o que significa pendente
  - o que significa aprovado
  - o que significa recusado
  - status da transação
  - status do saque
  - status do estorno
  - em mediação
  - chargeback
  - rascunho
  - expirado
  - estorno pendente
  - status da cobrança
  - creditada
  - glossário
fontes:
  - backend/prisma/schema.prisma
  - frontend/src/app/(dashboard)/transacoes/page.tsx
  - frontend/src/features/saques/utils/saques-format.ts
  - frontend/src/features/transacoes/participations.ts
  - frontend/src/app/(dashboard)/cobrancas/page.tsx
  - backend/src/application/use-cases/webhook/process-dom-webhook.use-case.ts
  - docs/business-rules.md
---

# Glossário de status

## Objetivo

Traduzir todos os status que o usuário vê em transações, saques, estornos, cobranças e participações.

## Pré-requisitos

Nenhum.

## Passo a passo

Procure o status na tabela da sua tela (Transações, Saques, Cobranças ou detalhe da transação) e veja o significado abaixo.

## Resultado/estados

### Transação (venda)

| Status na tela   | Código         | Significado                                                                                    |
| ---------------- | -------------- | ---------------------------------------------------------------------------------------------- |
| Rascunho         | DRAFT          | Cobrança criada, ainda não enviada ao pagamento.                                               |
| Pendente         | PENDING        | Aguardando pagamento ou confirmação (ex.: Pix/boleto não pago). Não conta como venda aprovada. |
| Aprovado         | COMPLETED      | Pagamento confirmado; o líquido foi creditado no saldo.                                        |
| Recusado         | FAILED         | Pagamento negado ou falhou. Nada é creditado.                                                  |
| Estornado        | REFUNDED       | Valor devolvido ao comprador; o líquido foi debitado do seu saldo.                             |
| Expirado         | EXPIRED        | Prazo para pagamento acabou.                                                                   |
| Em mediação      | IN_MEDIATION   | Disputa aberta; o valor sai do disponível e fica em "Saldo em processamento".                  |
| Chargeback       | CHARGEBACK     | Contestação no cartão; valor debitado do saldo.                                                |
| Estorno pendente | PENDING_REFUND | Pedido de estorno em andamento (a adquirente DOM trata o estorno pendente como estorno).       |

### Estorno

- **Estorno total**: venda vira Estornado.
- **Estorno parcial**: venda continua Aprovado; o detalhe mostra **Valor estornado** e **Saldo restante**; só a parte proporcional é debitada.

### Saque

| Status na tela | Código interno       | Significado                                                      |
| -------------- | -------------------- | ---------------------------------------------------------------- |
| Pendente       | PENDING (PENDENTE)   | Pedido aguardando análise (até 48 horas úteis); valor reservado. |
| Aprovado       | APPROVED (APROVADA)  | Saque aprovado e pago via PIX; valor debitado.                   |
| Pago           | COMPLETED (APROVADA) | Saque concluído (mesmo sentido de aprovado).                     |
| Recusado       | REJECTED (RECUSADA)  | Saque recusado; saldo devolvido; motivo disponível.              |

### Cobrança a pagar (tela Cobranças)

| Status    | Código                         | Significado                         |
| --------- | ------------------------------ | ----------------------------------- |
| Pendente  | PENDING                        | Aguardando pagamento.               |
| Vencida   | PENDING com vencimento passado | Pendente após a data de vencimento. |
| Paga      | PAID                           | Pagamento confirmado.               |
| Cancelada | CANCELED                       | Cancelada pela administração.       |

### Participação (coprodução/afiliação)

| Status               | Código       | Significado                             |
| -------------------- | ------------ | --------------------------------------- |
| Creditada            | AVAILABLE    | Sua parte já está no saldo.             |
| Em mediação          | LOCKED       | Parte retida por disputa.               |
| Estornada            | REVERSED     | Parte revertida por estorno/chargeback. |
| Aguardando pagamento | (sem estado) | Venda ainda não paga.                   |

### Natureza no extrato

Venda, Comissão, Coprodução, Afiliado, Saque, Estorno, Ajuste, Transferência, Outros.

## Regras e limites

- Apenas **Aprovado** conta como venda aprovada em relatórios e dashboard; Pendente e Recusado são contados em seções próprias.
- Estornos e chargebacks entram na contagem de estornos; vendas parcialmente estornadas também.
- Saque pendente bloqueia novo saque; aprovado ou recusado não.
- Status desconhecidos da adquirente são ignorados na sincronização e um pagamento concluído não volta para pendente ou falha.
- Status de maquinetas: Aprovado, Pendente, Recusado, Estornado.

## Erros e mensagens comuns

Não se aplica. Se aparecer um status em inglês ou código, informe o suporte.

## Perguntas frequentes

**P: Qual a diferença entre Pendente e Recusado?**
R: Pendente ainda pode ser pago; Recusado já falhou.

**P: Estorno pendente é o mesmo que estornado?**
R: Ainda não é definitivo na tela, mas indica pedido de estorno em andamento.

**P: Em mediação significa que perdi?**
R: Não; o valor fica retido durante a disputa.

**P: Aprovado e Pago no saque são diferentes?**
R: São o mesmo resultado final positivo, com nomes diferentes conforme o registro.

**P: O que é Rascunho?**
R: Uma cobrança criada mas não enviada ao pagamento.

## Quando escalar para humano

- Status que não muda há muito tempo ou que não corresponde ao pagamento real.
- Status exibido em inglês/código.

## Lacunas/incertezas

- Tratamento exato de PENDING_REFUND varia: no webhook DOM, "pending_refund" é mapeado para Estornado; o filtro da tela ainda lista Estorno pendente.
- Prazos de mediação e de expiração não aparecem no código lido.
