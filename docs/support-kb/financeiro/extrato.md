---
id: extrato
titulo: Extrato da conta (histórico de movimentações do saldo)
persona: vendedor
area: financeiro
palavras_chave:
  - extrato
  - histórico do saldo
  - por que meu saldo mudou
  - entradas e saídas
  - movimentação da carteira
  - onde vejo meus lançamentos
  - ajuste de saldo
  - estorno no extrato
  - em processamento
  - natureza do lançamento
fontes:
  - frontend/src/app/(dashboard)/extrato/page.tsx
  - frontend/src/features/extrato/utils/extrato-format.ts
  - frontend/src/features/extrato/types/extrato.types.ts
  - backend/src/application/use-cases/extrato/list-extrato.use-case.ts
  - docs/business-rules.md
---

# Extrato da conta

## Objetivo

Mostrar, linha a linha, tudo que aumentou ou diminuiu o seu saldo (vendas, comissões, saques, estornos, ajustes e transferências), para você entender por que o saldo está no valor atual.

## Pré-requisitos

- Conta de vendedor/cliente (o item **Extrato** não aparece para administradores).

## Passo a passo

1. Menu lateral, **Extrato** (`/extrato`).
2. Veja os cartões **Entradas no filtro** e **Saídas no filtro** (somas do que está filtrado).
3. Use os filtros: **Data inicial e final:**, **Tipo:** (Todos, Entradas, Saídas), **Natureza:** (Todas, Venda, Comissão, Coprodução, Afiliado, Saque, Estorno, Ajuste, Transferência) e **Descrição:** (campo Buscar, procura no texto do lançamento).
4. Para voltar ao padrão clique em **Limpar filtros**.
5. A tabela tem as colunas **Data**, **Descrição**, **Natureza**, **Valor** e **Em processamento**. São 20 linhas por página.
6. Se não houver resultados aparece **"Nenhum lançamento"**.

## Resultado/estados

- **Valor**: variação do saldo disponível. Positivo (verde, com +) é entrada; negativo é saída.
- **Em processamento**: variação do saldo bloqueado/em processamento (por exemplo, saque pedido ou venda em mediação). "-" quando não houve mudança.
- **Natureza** (tradução):
  - Venda: crédito de venda.
  - Comissão: comissão recebida.
  - Coprodução: sua parte como coprodutor.
  - Afiliado: comissão como afiliado.
  - Saque: reserva, aprovação ou devolução de saque.
  - Estorno: devolução ao comprador (débito).
  - Ajuste: correção feita pela administração ou conciliação.
  - Transferência: envio/recebimento entre contas.
  - Outros: lançamento sem natureza classificada.
- Se o lançamento não tem descrição, a tela mostra o nome da natureza.

## Regras e limites

- Só aparecem lançamentos que mudaram o saldo disponível ou o saldo em processamento; lançamentos puramente contábeis internos não aparecem.
- Datas e horas estão no horário de Brasília. O filtro de datas vai do início do primeiro dia ao fim do último dia.
- Os cartões de Entradas e Saídas somam apenas o que está dentro do filtro atual, não o total da conta.
- Ordenação: mais recentes primeiro.
- O saldo pertence à pessoa; quem tem várias plataformas vê tudo junto.
- Saque pedido: o valor bruto aparece como movimentação em "Em processamento" até aprovação (vira saída) ou recusa (volta).

## Erros e mensagens comuns

| Mensagem                     | Causa                                            | Solução                                       |
| ---------------------------- | ------------------------------------------------ | --------------------------------------------- |
| "Nenhum lançamento"          | Filtros sem resultado ou conta sem movimentação. | Clique em Limpar filtros ou amplie o período. |
| Tela em carregamento sem fim | Falha de rede/servidor.                          | Recarregar; persistindo, escalar.             |

## Perguntas frequentes

**P: Onde vejo por que meu saldo diminuiu?**
R: No Extrato, filtre por Tipo "Saídas" e veja a Natureza (Saque, Estorno, Ajuste, Transferência).

**P: O que significa "Em processamento" no extrato?**
R: É a variação do saldo que ainda está reservado ou em liquidação, por exemplo um saque pendente ou uma venda em mediação.

**P: Vi um lançamento de "Ajuste" que não fiz. O que é?**
R: Ajustes são correções feitas pela administração ou por conciliação do saldo. A descrição costuma explicar. Se não entender, escale para humano.

**P: Posso exportar o extrato?**
R: Não há botão de exportação do Extrato no código atual. Para vendas existe exportação CSV em Transações.

**P: Por que o total de Entradas não bate com meu saldo?**
R: Os cartões somam só o período/filtro escolhido. Limpe os filtros para ver o conjunto completo.

**P: Aparece estorno como saída. Por quê?**
R: Quando uma venda é estornada, o valor correspondente é debitado do seu saldo.

## Quando escalar para humano

- Lançamento de Ajuste sem explicação.
- Saldo que não bate com a soma do extrato.
- Entrada de venda esperada que não aparece depois de várias horas.

## Lacunas/incertezas

- Não há exportação do extrato nesta tela.
- Comportamento exato de cada ação interna (campo action) não é mostrado ao usuário; só a natureza e a descrição.

## Notas técnicas

- `GET /extrato` (page, pageSize, dataInicio, dataFim, tipo ENTRADA|SAIDA, natureza, busca). Fonte: BalanceLog do usuário com balanceDelta ou lockedDelta diferente de zero.
