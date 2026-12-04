---
id: taxas-configuracoes
titulo: Tela Configurações > Taxas (taxas fixas por transação e resumo de deduções)
persona: vendedor
area: financeiro
palavras_chave:
  - quais são as taxas
  - taxa por transação
  - taxa de cashback
  - cashback fixo
  - resumo de deduções
  - quanto a simintpay cobra
  - taxa de transação
  - taxa fixa por venda
  - como é calculado o líquido
  - valor líquido da venda
fontes:
  - frontend/src/app/(dashboard)/configuracoes/taxas/page.tsx
  - backend/src/application/use-cases/settings/get-taxes.use-case.ts
  - backend/src/modules/platform-taxas/platform-taxas.store.ts
  - backend/src/modules/platform-taxas/platform-taxas.keys.ts
  - docs/business-rules.md
---

# Configurações > Taxas

## Objetivo

Mostrar, em reais, as taxas fixas aplicadas às suas transações e como o líquido é calculado.

## Pré-requisitos

- Conta logada. Rota `/configuracoes/taxas` (no código não há link direto para ela no menu lateral; acesso por endereço ou por link do suporte).

## Passo a passo

1. Abra **Configurações • Taxas** ("Taxas e custos aplicados às suas transações.").
2. Cartão **Taxas Fixas Operacionais**: **Taxa por Transação** ("Cobrada em todas as vendas (Pix, Débito, Crédito, Link)") e **Taxa de Cashback Fixo** ("Dedução obrigatória por transação realizada").
3. Cartão **Resumo de Deduções**: "Total de taxas fixas por transação" (soma dos dois acima) e o texto de como o líquido é calculado.
4. Cartão **Taxa de Transação** (selo **Sim Int Pay**): taxa fixa cobrada nos repasses, que "cobre os custos operacionais de cashback e processamento por transação".

## Resultado/estados

- Os valores mostrados vêm da configuração efetiva da sua plataforma (ou global, quando não há personalização).
- Valores de referência exibidos se a informação não carregar: Taxa por Transação R$ 1,00, Cashback R$ 3,00, Taxa de Transação R$ 4,00. Valores reais dependem da sua conta.
- A tela é somente leitura; não é possível editar taxas aqui.

## Regras e limites

- A tela informa: "O valor líquido das suas vendas será calculado subtraindo o MDR (%) + R$ X do valor bruto." (X = total de taxas fixas).
- As taxas são fixas por transação, independentemente do valor ou do método de pagamento.
- O cashback é um custo fixo em reais, nunca percentual. Se o cashback da DOM estiver desativado para a sua conta, o valor mostrado é zero.
- Esta tela traz parte das regras antigas de taxas fixas. As novas cobranças de links, assinaturas e plataformas usam a política financeira versionada (taxas por modalidade e parcela, taxa alvo, juros) descrita em "taxas-juros-politica-financeira". Em caso de diferença, vale a política financeira da plataforma.
- Alterações de taxas valem apenas para novas cobranças; histórico não é recalculado.
- Somente o administrador altera taxas; o vendedor só consulta (e, no caso de juros, escolhe quanto repassar ao comprador).

## Erros e mensagens comuns

| Mensagem                                | Causa                                                                                    | Solução                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Spinner de carregamento que não termina | Falha de rede/servidor.                                                                  | Recarregar; escalar se persistir.                   |
| Valores diferentes dos da venda         | A venda usa a política vigente na data, e pode haver taxa percentual/MDR além das fixas. | Ver o detalhe da venda (Total de taxas) ou escalar. |

## Perguntas frequentes

**P: Quanto a SimIntPay cobra por venda?**
R: Depende da modalidade (Pix, boleto, cartão por parcela) e da sua plataforma. Veja "Plataformas > Taxas, juros e simulação" para simular. Esta tela mostra as taxas fixas por transação.

**P: O que é o cashback fixo que é descontado?**
R: É um custo fixo em reais por transação ligado ao cashback do cartão/Pix da DOM; quando desativado para a sua conta, é zero.

**P: Como o valor líquido é calculado?**
R: Valor bruto menos o MDR (percentual) menos o total de taxas fixas. Em plataformas com taxa alvo, o total de taxas fica no percentual combinado.

**P: Posso alterar as taxas por aqui?**
R: Não. Peça ao suporte/administração.

**P: Por que tem "MDR" na explicação?**
R: MDR é a taxa percentual de processamento da adquirente aplicada ao pagamento.

## Quando escalar para humano

- Pedido de redução/alteração de taxas.
- Taxa cobrada diferente da exibida.
- Dúvida sobre taxa alvo ou cashback.

## Lacunas/incertezas

- A tela usa o modelo de taxas fixas legado (taxa por transação, cashback, taxa de transação) e pode não refletir a política financeira por parcela; não há aviso sobre isso na tela.
- Rota sem link no menu lateral no código lido.
