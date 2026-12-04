---
id: relatorio-financeiro
titulo: Relatórios financeiros (visão geral e saldo das plataformas)
persona: vendedor
area: financeiro
palavras_chave:
  - relatório
  - relatórios financeiros
  - total de vendas
  - receita total
  - lucro bruto
  - quantidade de clientes
  - total de taxas
  - juros brutos
  - taxa de saque no relatório
  - saldo das plataformas
  - faturado
  - relatório por plataforma
  - vendas por método de pagamento
  - resultados mensais
  - comissões de afiliados
fontes:
  - frontend/src/app/(dashboard)/relatorio/page.tsx
  - frontend/src/app/(dashboard)/relatorio/components/UnifiedReports.tsx
  - frontend/src/app/(dashboard)/relatorio/components/ReportSummaryCards.tsx
  - frontend/src/app/(dashboard)/relatorio/components/ReportMovementSections.tsx
  - frontend/src/app/(dashboard)/relatorio/components/ReportFilterFields.tsx
  - frontend/src/app/(dashboard)/relatorio/components/OwnedReportSeries.tsx
  - frontend/src/app/(dashboard)/relatorio/components/PlatformBalanceCard.tsx
  - frontend/src/app/(dashboard)/relatorio/components/BalanceTotalCards.tsx
  - docs/business-rules.md
---

# Relatórios financeiros

## Objetivo

Analisar o desempenho das plataformas das quais você é dono: vendas, receita, taxas, estornos e saldo por plataforma.

## Pré-requisitos

- Conta de vendedor/cliente com ao menos uma plataforma cadastrada. Sessões de integração (tokens) não acessam os relatórios.

## Passo a passo

1. Menu lateral, **Relatórios** (`/relatorio`). Título **Relatórios Financeiros** ("Movimentações das plataformas das quais você é dono.").
2. Abas: **Visão geral** e **Saldo das plataformas** (na URL `?aba=saldos`).
3. Na Visão geral, defina os filtros: **Período**, **Método de pagamento** (Todos, PIX, Crédito, Débito, Boleto) e plataforma (**Todas as minhas plataformas** ou uma/várias).
4. Clique em **Pesquisar** para atualizar ("Atualizando relatório") ou **Limpar filtros** ("Filtros restaurados").
5. Leia as seções: **Visão Geral**, **Custos**, **Movimentações** e os gráficos **Resultados mensais**, **Vendas por status** e **Vendas por método**.
6. Na aba **Saldo das plataformas**, escolha o período e pesquise plataforma pelo nome; cada plataforma mostra seu saldo.

## Resultado/estados

**Visão Geral**

- **Total de vendas**: transações aprovadas no período, incluindo recebimentos de coprodução creditados.
- **Receita Total**: valor bruto das vendas aprovadas mais participações de coprodução creditadas.
- **Lucro bruto**: líquido das vendas, participações de coprodução e comissões de afiliado antes dos custos.
- **Quantidade de clientes**: compradores únicos por CPF nas vendas aprovadas do período. Compras sem CPF não entram.

**Custos**

- **Total de taxas SimIntPay**: taxas cobradas nas vendas do período.
- **Juros brutos**: juros de parcelamento cobrados do comprador.
- **Taxa de saque**: total de taxa cobrada nos saques do período.

**Movimentações**: **Vendas aprovadas**, **Vendas pendentes**, **Vendas recusadas**, **Maquinetas** (se houver), **Estornos**, **Chargebacks**, **Coprodução** (participações creditadas na sua carteira), **Afiliação** (comissões creditadas em vendas de outros proprietários) e **Comissões de afiliados** (quanto foi pago a afiliados nas suas vendas; já descontado do líquido e não é taxa).

**Saldo das plataformas**: cartões com **Saldo disponível para saque**, **Faturado (período)** e **Saque (período)**.

- Faturado e Saque são do período filtrado; o saldo é acumulado.
- "Inativa" aparece em plataformas desativadas (histórico continua legível).

## Regras e limites

- Datas em horário de Brasília; data inicial inclusiva e final até o fim do dia.
- Os valores vêm do líquido persistido das vendas; se uma venda antiga não tem líquido registrado, ele não é estimado e a lacuna é sinalizada (aparece "Não informado" ou "Quantidade não informada").
- O relatório mostra só histórico atribuído às suas plataformas: vendas sem marca de plataforma não entram. Troca de dono de plataforma não transfere receitas antigas.
- "Quantidade de clientes" conta CPF único, 11 dígitos; e-mail ou telefone não substituem CPF.
- O filtro de método de pagamento vale para vendas; os saques não são filtrados por método e não são rateados entre plataformas.
- Custos incluem taxas dos saques aprovados/concluídos; saques pendentes ou recusados não entram.
- O vendedor nunca vê custo da adquirente nem margens SimIntPay.
- Carteira compartilhada: dono de várias plataformas tem um só saldo; os saldos por plataforma são parcelas calculadas do histórico (vendas e comissões menos saques identificados). Histórico sem plataforma fica em "Outros".
- O saldo por plataforma é informativo: não autoriza saque além do saldo disponível da carteira.

## Erros e mensagens comuns

| Mensagem                                                          | Causa                                     | Solução                                             |
| ----------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------- |
| "Não foi possível verificar sua sessão."                          | Sessão inválida.                          | Entrar novamente.                                   |
| "Acesso à plataforma mudou. Selecione uma plataforma disponível." | Plataforma selecionada deixou de ser sua. | Escolher outra plataforma.                          |
| "Não informado" / "Quantidade não informada"                      | Falta de dado persistido.                 | Normal em histórico antigo; escalar se for recente. |

## Perguntas frequentes

**P: Por que o relatório não mostra minha venda?**
R: Só entram vendas com a plataforma identificada e aprovadas (ou nas demais seções, com o status correspondente). Verifique período, método e plataforma.

**P: O que é "Faturado (período)"?**
R: O que as vendas da plataforma geraram no período filtrado (líquido). "Saque (período)" é o que foi sacado ou está pendente no período.

**P: Por que o saldo por plataforma não corresponde ao meu saldo total?**
R: A carteira é única por pessoa; a soma dos blocos (inclusive "Outros") fecha com a carteira.

**P: Como vejo vendas por forma de pagamento?**
R: No gráfico **Vendas por método** ou filtrando por Método de pagamento.

**P: O que é "Juros brutos"?**
R: Juros de parcelamento pagos pelo comprador nas vendas do período.

**P: Quantos clientes únicos tive?**
R: Veja "Quantidade de clientes" (CPFs únicos nas vendas aprovadas).

## Quando escalar para humano

- Relatório que diverge do Extrato ou das Transações.
- Plataforma que não aparece na lista.
- Vendas antigas sem líquido registrado.

## Lacunas/incertezas

- Exportação dos relatórios não foi encontrada nesta tela.
- O mês de referência dos "Resultados mensais" segue o período filtrado; detalhes de agrupamento não foram verificados.
