---
id: transacoes-listagem-filtros
titulo: Listar, filtrar, pesquisar e exportar transações (vendas)
persona: vendedor
area: financeiro
palavras_chave:
  - ver minhas vendas
  - listar transações
  - filtrar transações
  - buscar venda pelo cpf ou email do cliente
  - procurar transação por código
  - exportar vendas csv
  - baixar relatório de transações
  - intervalo máximo de 3 meses
  - venda não aparece
  - transação pendente
  - filtro por plataforma
  - maquinetas e app
fontes:
  - frontend/src/app/(dashboard)/transacoes/page.tsx
  - frontend/src/features/transacoes/services/transacoes.service.ts
  - frontend/src/features/transacoes/types/transacoes.types.ts
  - backend/src/application/use-cases/transactions/list-transactions.use-case.ts
  - backend/src/presentation/controllers/transactions.controller.ts
  - docs/business-rules.md
  - docs/transaction-platform-tag.md
---

# Listar, filtrar e exportar transações

## Objetivo

Ver todas as vendas que passaram pela sua conta (incluindo suas participações como coprodutor ou afiliado), encontrar uma venda específica e exportar para planilha.

## Pré-requisitos

- Conta de vendedor/cliente logada. Administradores veem todas as transações e colunas extras.

## Passo a passo

1. Menu lateral, **Transações** (`/transacoes`).
2. Use os filtros no topo:
   - **Plataforma:** (Todas ou uma das suas plataformas).
   - **Data inicial e final:** (período; máximo de 3 meses).
   - **Status da transação:** (Todos, Rascunho, Pendente, Aprovado, Recusado, Estornado, Expirado, Em mediação, Chargeback, Estorno pendente).
   - **Forma de pagamento:** (Todos, Boleto, Cartão de crédito, Cartão de débito, Pix).
   - **Buscar transação:** campo de texto "ID, referência ou descrição". A busca também encontra por nome, e-mail e CPF/CNPJ do comprador.
3. Clique em **Pesquisar** para aplicar a busca por texto; os filtros de lista aplicam ao serem escolhidos. **Limpar tudo** remove todos os filtros.
4. A tabela mostra: **Data**, **Código da transação**, **Comprador** (nome e e-mail), **Plataforma**, **Descrição**, ícone da forma de pagamento (Pix, Boleto ou Cartão), **Status**, **Valor bruto**, **Valor líquido** e **Participação** (sua parte, quando há coprodução/afiliação). Clique na linha para abrir o detalhe.
5. Para exportar: botão **Exportar** > escolha o período em **Exportar Transações** > **Confirmar Exportação**. Gera um arquivo `.csv` (`transacoes_<número>.csv`).
6. Contas Renovada/Bosque veem abas **Todas / Maquinetas / App** e o menu Exportar com **Somente maquinetas**, **Somente app**, **Todas (app + maquinetas)**.

## Resultado/estados

Status exibido na coluna **Status** (tradução):

- **Aprovado**: pagamento confirmado e creditado.
- **Pendente**: aguardando pagamento (Pix/boleto não pagos ainda) ou confirmação.
- **Recusado**: pagamento negado/falhou.
- **Estornado**: valor devolvido ao comprador.
- **Rascunho**: cobrança criada mas ainda não enviada ao pagamento.
- **Expirado**: prazo para pagar acabou.
- **Em mediação**: disputa aberta; o valor fica retido em "Saldo em processamento".
- **Chargeback**: comprador contestou a compra no cartão e o valor foi retirado.
- **Estorno pendente**: pedido de estorno em andamento.
  Ver o arquivo "glossario-status" para detalhes.

## Regras e limites

- Intervalo máximo de datas: 3 meses calendário (validado na tela). Acima disso aparece "O intervalo máximo permitido é de 3 meses. Ajuste as datas para pesquisar." e a consulta não roda.
- Página com 20 itens. Exportação busca em blocos de 100.
- O vendedor vê: vendas da própria conta, vendas em que é coprodutor, afiliado ou afiliado de margem. Vendas de outros donos de plataforma não aparecem (há regras especiais de maquinetas para contas Renovada).
- Valor líquido já desconta as taxas SimIntPay; custos da adquirente e margens da SimIntPay não são mostrados ao vendedor.
- Quem é só afiliado vê apenas a própria comissão, sem dados do comprador.
- O vínculo da transação com uma plataforma vem de uma marca gravada na própria transação. Só o administrador pode alterar a plataforma de uma transação (no menu da coluna Plataforma > "Alterar plataforma da transação" > "Confirmar alteração").
- Transações sem plataforma aparecem com "-" em Plataforma e não entram nos relatórios por plataforma.
- Colunas **Custo da adquirente**, **Participações** e **Adicional SimIntPay** e o filtro **Adquirente** são só para admin.
- CSV do usuário: colunas ID, Comprador, Documento, E-mail, Status, Valor Bruto, Lucro/Prejuízo, Data (e colunas de custos). Separador vírgula, valores com vírgula decimal, codificação UTF-8.

## Erros e mensagens comuns

| Mensagem                                                                                                                                                 | Causa                                                           | Solução                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------- |
| "O intervalo máximo permitido é de 3 meses. Ajuste as datas para pesquisar."                                                                             | Período maior que 3 meses.                                      | Reduza o período; exporte em blocos.            |
| "Nenhuma transação sincronizada" / "O ledger local ainda não possui transações para estes filtros. Aguarde a próxima sincronização ou ajuste o período." | Sem resultados para os filtros ou venda ainda não sincronizada. | Ajuste filtros/período; aguarde alguns minutos. |
| "Nenhuma transação encontrada no período" (aviso ao exportar)                                                                                            | Exportação sem resultados.                                      | Escolha outro período.                          |
| "Erro na exportação: Ocorreu um erro ao gerar o arquivo"                                                                                                 | Falha ao gerar CSV.                                             | Tente de novo com período menor.                |
| "Data inválida; use YYYY-MM-DD" / "Data inicial deve ser anterior à data final"                                                                          | Datas inválidas ou invertidas.                                  | Corrija o período.                              |
| "Não foi possível associar a plataforma"                                                                                                                 | (Admin) falha ao alterar plataforma.                            | Tentar de novo; escalar.                        |

## Perguntas frequentes

**P: Fiz uma venda e não aparece na lista. O que faço?**
R: Confira o filtro de data e plataforma, clique em Limpar tudo. Vendas entram quando o pagamento é registrado (por sincronização/webhook), então pode levar alguns minutos. Procure pelo e-mail ou CPF do comprador na busca.

**P: Como acho a venda de um cliente específico?**
R: No campo "Buscar transação", digite o nome, e-mail, CPF/CNPJ ou o código da transação.

**P: Posso ver transações de mais de 3 meses?**
R: Uma consulta de cada vez cobre no máximo 3 meses. Faça várias consultas por períodos ou exporte por blocos.

**P: Como baixo minhas vendas em planilha?**
R: Botão Exportar > escolha o período > Confirmar Exportação. O CSV abre no Excel.

**P: O que é "Participação"?**
R: Sua parte da venda quando você é coprodutor ou afiliado. Em vendas só suas, a coluna fica vazia.

**P: Minha venda aparece sem plataforma. Posso trocar?**
R: Não pelo painel do vendedor; só o administrador altera a plataforma da transação. Peça ao suporte.

**P: Por que o valor líquido é menor que o bruto?**
R: Porque são descontadas as taxas SimIntPay (ver "taxas-configuracoes").

## Quando escalar para humano

- Venda paga pelo cliente que não aparece após 1 hora.
- Transação sem plataforma ou na plataforma errada (somente admin altera).
- Divergência entre valor pago e valor líquido.
- Erro persistente ao exportar.

## Lacunas/incertezas

- Filtros por nome/documento/e-mail do comprador existem no código mas estão ocultos na tela atual; a caixa "Buscar transação" cobre esses campos.
- O limite de 3 meses é aplicado pela tela; não encontrei bloqueio equivalente na API.
- Participação exata por tipo de vínculo depende do acordo de coprodução/afiliação.

## Notas técnicas

- `GET /transacoes` (page, limit, status, payment_method, acquirer, q, plataforma, tipoTransacao, begin_date, end_date). `PATCH /transacoes/:id/plataforma` somente admin. A plataforma da transação é a coluna `platformTag`.
