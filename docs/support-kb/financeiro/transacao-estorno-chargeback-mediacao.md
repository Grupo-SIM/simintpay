---
id: transacao-estorno-chargeback-mediacao
titulo: Estorno (total e parcial), chargeback e mediação: o que acontece com a venda e o saldo
persona: vendedor
area: financeiro
palavras_chave:
  - estorno
  - estornar venda
  - cliente pediu reembolso
  - reembolso parcial
  - chargeback
  - contestação de cartão
  - mediação
  - disputa
  - saldo retido
  - em mediação
  - venda estornada saldo
  - devolver dinheiro ao cliente
  - estorno pendente
fontes:
  - frontend/src/components/transactions/RefundTransactionDialog.tsx
  - frontend/src/app/(dashboard)/transacoes/[id]/page.tsx
  - backend/src/application/use-cases/transactions/refund-transaction.use-case.ts
  - backend/src/application/use-cases/webhook/process-dom-webhook.use-case.ts
  - backend/src/modules/coproduction/coproduction-settlement.ts
  - docs/business-rules.md
---

# Estorno, chargeback e mediação

## Objetivo

Explicar como a SimIntPay trata devolução de dinheiro ao comprador e disputas, e como isso muda o status da venda e o seu saldo.

## Pré-requisitos

- Para o vendedor: apenas acompanhar. O estorno iniciado pela SimIntPay é uma ação do administrador.

## Passo a passo

**Para o vendedor acompanhar:**

1. Abra **Transações** > filtre **Status da transação** por Estornado, Em mediação, Chargeback ou Estorno pendente.
2. Clique na venda. Em **Detalhes do pagamento** veja **Valor estornado** e **Saldo restante**.
3. Veja o efeito no **Extrato** (natureza Estorno, ou "Em processamento" para mediação) e no **Dashboard** (cartões Estornos e Chargeback).

**Para o administrador estornar (atendimento deve encaminhar):**

1. Abrir o detalhe da transação aprovada.
2. Clicar em **Estornar na adquirente**; janela **Estornar transação**.
3. Escolher **Total** ou **Parcial** (neste caso informar **Valor a estornar (R$)**), opcional **Motivo (opcional)** (até 200 caracteres).
4. Clicar em **Estornar R$ X**. Resultado: "Estorno solicitado: A adquirente processou o pedido. O saldo é atualizado quando ela confirmar."

## Resultado/estados

- **Estorno total**: a venda passa a **Estornado** e o líquido é retirado do saldo do dono.
- **Estorno parcial**: a venda continua **Aprovado**; o detalhe mostra **Valor estornado** e **Saldo restante**; só a parte proporcional é retirada do seu saldo.
- **Estorno pendente**: pedido de estorno em andamento na adquirente.
- **Em mediação**: disputa aberta pelo comprador. O valor da venda sai do **Saldo disponível** e fica retido em **Saldo em processamento** até a decisão. Participações de coprodução mostram **Em mediação**.
- **Chargeback**: o comprador contestou a compra no cartão; o valor da venda é debitado do saldo (a venda vira Chargeback).
- Após a conclusão, o saldo reflete o resultado; as participações de coprodutores e afiliados são revertidas na mesma proporção.

## Regras e limites

- A SimIntPay trata o total estornado informado pela adquirente como verdade; cada novo total gera um lançamento de estorno sem duplicar.
- O débito no saldo é proporcional ao valor bruto devolvido. Comissões de afiliado e partes de coprodução também são revertidas proporcionalmente; no estorno total reverte-se apenas o restante ainda não revertido.
- Estorno maior que o valor da venda é recusado e nada é debitado.
- Se o estorno zera o saldo, ele é registrado sem débito próprio e o status Estornado reverte apenas o que falta (regra de negócio). O vendedor deve acompanhar o extrato.
- Iniciar estorno pela SimIntPay: somente administrador; somente venda **Aprovada**, com adquirente que suporte estorno (hoje a DOM) e com saldo estornável. A chamada não altera o saldo na hora: o saldo muda quando a adquirente confirma (webhook/sincronização).
- Estorno pela SimIntPay não pode ser desfeito.
- Em relatórios, o valor de estorno é o líquido das vendas Estornadas/Chargeback mais a parte líquida estornada das vendas parcialmente estornadas, sem contar duas vezes. A venda parcialmente estornada continua em "vendas".
- Chargeback pode ser aberto pelo comprador diretamente com o banco; o vendedor não consegue contestar por esta tela.

## Erros e mensagens comuns

| Mensagem                                                          | Causa                               | Solução                                |
| ----------------------------------------------------------------- | ----------------------------------- | -------------------------------------- |
| "Exige administrador"                                             | Usuário comum tentou estornar.      | Encaminhar ao suporte/admin.           |
| "Só é possível estornar transações aprovadas"                     | Venda não está Aprovada.            | Verificar o status.                    |
| "A adquirente desta transação não suporta estorno pela SimIntPay" | Adquirente sem suporte a estorno.   | Estornar direto na adquirente (admin). |
| "Transação já totalmente estornada"                               | Sem saldo estornável.               | Nada a fazer.                          |
| "Valor de estorno inválido"                                       | Valor zero/negativo.                | Informar valor válido.                 |
| "Valor acima do saldo estornável (R$ X)"                          | Parcial maior que o restante.       | Reduzir o valor.                       |
| "Já existe um estorno em andamento"                               | Estorno anterior ainda processando. | Aguardar.                              |
| "Transação sem identificação na adquirente ou credencial ausente" | Falta ID externo/credencial.        | Escalar para o admin.                  |
| "Não foi possível estornar" (aviso)                               | Falha na chamada à adquirente.      | Tentar de novo; escalar.               |
| "Informe um valor entre R$ 0,01 e R$ X"                           | Valor fora da faixa na janela.      | Corrigir.                              |

## Perguntas frequentes

**P: Um cliente pediu reembolso. Eu consigo estornar sozinho?**
R: Não pelo painel. O estorno é feito pela administração SimIntPay (ou diretamente na adquirente). Abra um chamado com o código da transação e o valor (total ou parcial).

**P: Quando o estorno afeta meu saldo?**
R: Quando a adquirente confirma. Pode levar alguns minutos ou mais.

**P: O que é "Em mediação"? Perdi meu dinheiro?**
R: Não necessariamente. O comprador abriu uma disputa; o valor da venda sai do disponível e fica retido em "Saldo em processamento". Se a disputa terminar em chargeback, o valor é debitado. O desfecho a favor do vendedor depende da adquirente; em caso de dúvida, escalar.

**P: Houve estorno parcial; minha venda continua aprovada?**
R: Sim. O detalhe mostra o valor estornado e o saldo restante e só essa parte é descontada.

**P: Chargeback e estorno são a mesma coisa?**
R: Não. Estorno é devolução pedida/autorizada; chargeback é contestação do comprador junto ao cartão.

**P: Como o estorno afeta coprodutores e afiliados?**
R: As participações são revertidas na mesma proporção do valor devolvido.

## Quando escalar para humano

- Qualquer pedido de estorno ou reembolso.
- Venda em mediação ou chargeback e o vendedor quer contestar.
- Saldo debitado de forma diferente da esperada.
- Estorno solicitado que não refletiu após 24 horas.

## Lacunas/incertezas

- A regra de retenção do MDR no estorno e a proporção exata do líquido ainda não foram confirmadas com a adquirente (DOM) segundo as regras de negócio.
- O formato do valor enviado ao estorno (centavos) ainda não foi confirmado em sandbox.
- Não há no painel do vendedor botão para contestar chargeback ou mediação.
- Prazos de mediação não estão definidos no código.

## Notas técnicas

- `POST /transacoes/:id/estorno` ({ amount?, reason? }), somente admin. Status DOM mapeados: refunded/pending_refund para Estornado; chargeback para Chargeback; in_mediation/dispute_pending para Em mediação.
