---
id: carteira-saldos
titulo: Carteira e saldos (disponível, em processamento, carteira compartilhada entre plataformas)
persona: vendedor
area: financeiro
palavras_chave:
  - saldo
  - saldo disponível
  - saldo bloqueado
  - saldo em processamento
  - carteira
  - carteira compartilhada
  - várias plataformas mesmo saldo
  - saldo por plataforma
  - quando posso sacar
  - saldo não bate
  - por que meu saldo diminuiu
  - saldo negativo
fontes:
  - frontend/src/app/(dashboard)/saques/page.tsx
  - frontend/src/app/(dashboard)/painel/page.tsx
  - frontend/src/app/(dashboard)/relatorio/components/BalanceTotalCards.tsx
  - backend/src/application/use-cases/withdraw/get-withdraw-summary.use-case.ts
  - backend/src/application/use-cases/withdraw/request-withdraw.use-case.ts
  - backend/src/modules/wallet-ledger
  - backend/src/application/use-cases/webhook/process-dom-webhook.use-case.ts
  - docs/business-rules.md
---

# Carteira e saldos

## Objetivo

Explicar como o seu saldo funciona: o que é disponível, o que está em processamento e como a carteira é compartilhada entre as suas plataformas.

## Pré-requisitos

- Conta criada (toda conta nasce com carteira zerada).

## Passo a passo

1. **Saldo disponível** e **Saldo em processamento**: veja em **Saques** (`/saques`) ou no **Dashboard** (Disponível / Em processamento).
2. Para entender cada movimento: **Extrato** (`/extrato`), colunas **Valor** e **Em processamento**.
3. Para ver a parte de cada plataforma: **Relatórios** > aba **Saldo das plataformas**.
4. Para usar o saldo: **Solicitar saque** (Saques) ou **Transferir** (Transferências).

## Resultado/estados

- **Saldo disponível** = saldo total menos o saldo bloqueado, nunca abaixo de zero na tela. É o que pode ser sacado ou transferido.
- **Saldo em processamento (bloqueado)** = valores reservados: saque pendente (valor bruto) e vendas em mediação.
- Venda aprovada: soma o líquido ao saldo disponível.
- Saque pedido: o bruto passa de disponível para processamento; aprovado, é debitado; recusado, volta ao disponível.
- Mediação: o valor da venda sai do disponível e vai para processamento.
- Estorno/Chargeback: debitam o saldo.
- Transferência: debita/credita o disponível.
- Ajuste: correção administrativa ou conciliação.

## Regras e limites

- **A carteira é da pessoa, não da plataforma.** Plataformas do mesmo dono compartilham o mesmo saldo; não existe saldo separado por plataforma. Selecionar uma plataforma em operações financeiras só define a política (taxa/mínimo) e a etiqueta do saque.
- Nos relatórios, o "saldo por plataforma" é a parcela da carteira atribuída a cada plataforma (créditos das vendas identificadas menos saques identificados). Histórico sem plataforma fica em "Outros" para a soma fechar com a carteira. A soma não é duplicada entre plataformas.
- Disponibilidade para saque = max(0, saldo − bloqueado); a mesma regra vale para toda conta (plataforma própria, coprodução, afiliado).
- Todo movimento do saldo grava um lançamento no extrato; diferenças históricas entram como Ajuste. Há conciliação automática (somente leitura) que alerta divergências.
- Saldo mostrado em **Faturado (período)** e **Saque (período)** nos relatórios refere-se ao período filtrado; o saldo é acumulado.
- Participações de coprodução e comissões de afiliado entram na mesma carteira.
- Venda cancelada/estornada reduz o saldo; o status Estornado reverte apenas o que falta.
- Carteira sempre existe: se faltar, ela é criada zerada ao cobrar ou transferir.
- Não há valor mínimo de saldo para manter na conta.
- Administradores podem corrigir saldos com auditoria (valores anteriores, posteriores e motivo); histórico de transações não é apagado.

## Erros e mensagens comuns

| Mensagem                                             | Causa                        | Solução                        |
| ---------------------------------------------------- | ---------------------------- | ------------------------------ |
| "Saldo insuficiente..." (saque/transferência)        | Valor acima do disponível.   | Reduzir ou aguardar liberação. |
| "Wallet não encontrada" / "Carteira não encontrada"  | Conta sem carteira.          | Escalar para humano.           |
| "Carteira (Wallet) não encontrada para este usuário" | Mesmo problema na aprovação. | Escalar.                       |

## Perguntas frequentes

**P: Por que tenho saldo mas não consigo sacar tudo?**
R: Parte pode estar em "Saldo em processamento" (saque pendente ou mediação), e o valor mínimo de saque e a taxa também se aplicam.

**P: Tenho várias plataformas, cada uma tem um saldo?**
R: Não. A carteira é única por pessoa. O relatório "Saldo das plataformas" mostra apenas a parcela atribuída a cada uma.

**P: Quando o dinheiro de uma venda fica disponível?**
R: Quando a venda é aprovada e creditada, o líquido entra no saldo disponível. O código não define um prazo extra de liberação.

**P: Meu saldo diminuiu sozinho. Por quê?**
R: Veja o Extrato: pode ser estorno, chargeback, saque aprovado, transferência ou ajuste.

**P: O que é saldo em processamento?**
R: Valor reservado ou em liquidação, como saque pendente e vendas em mediação.

**P: Posso ficar com saldo negativo?**
R: O disponível mostrado nunca fica abaixo de zero; relatórios por plataforma podem mostrar saldo atribuído negativo. Em dúvida, escalar.

## Quando escalar para humano

- Saldo que não bate com o extrato.
- Saldo em processamento que não libera.
- Conta sem carteira.
- Pedido de ajuste de saldo.

## Lacunas/incertezas

- Prazo de liberação (D+) de saldo de cada meio de pagamento não aparece no código lido.
- Regras de saldo negativo da carteira no estorno não estão totalmente descritas.
