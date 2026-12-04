---
id: maquinetas
titulo: Maquinetas (POS): vendas físicas, tela Maquinetas e abas em Transações
persona: vendedor
area: financeiro
palavras_chave:
  - maquineta
  - vendas na maquininha
  - POS
  - venda física
  - terminal
  - sincronizar histórico maquineta
  - NSU
  - bandeira
  - lucro líquido maquineta
  - taxa da maquineta
  - maquineta não aparece
  - transações de maquinetas
fontes:
  - frontend/src/app/(dashboard)/maquinetas/page.tsx
  - frontend/src/features/maquinetas/services/maquinetas.service.ts
  - frontend/src/app/(dashboard)/transacoes/page.tsx
  - frontend/src/components/layout/sidebar.tsx
  - backend/src/presentation/controllers/maquinetas.controller.ts
  - docs/business-rules.md
  - docs/transaction-platform-tag.md
---

# Maquinetas (vendas físicas / POS)

## Objetivo

Acompanhar as vendas feitas em maquinetas (cartão e Pix presencial) e entender como elas aparecem nos relatórios e no saldo.

## Pré-requisitos

- Conta vinculada a maquinetas (hoje, plataformas como Renovada e Bosque). Quem não tem maquinetas não vê esse recurso.

## Passo a passo

**Pela página Maquinetas (`/maquinetas`)**

1. O item **Maquinetas** aparece no menu apenas para administradores de contas Renovada. Para vendedores, use as abas em Transações (abaixo).
2. Filtre por **Período:** e **Status:** (Todos, Aprovado, Pendente, Recusado); **Limpar filtros** restaura.
3. Botão **Sincronizar histórico** (mostra "Sincronizando...") busca vendas antigas da adquirente. Resultado em faixa verde com a mensagem do servidor, ou "Erro ao sincronizar: ..." em vermelho.
4. Colunas: **DATA/HORA**, **TERMINAL**, **LUCRO LÍQUIDO**, **STATUS**, **MÉTODO**, **BANDEIRA**, **NSU**. Cada página tem 50 itens.

**Pela página Transações (vendedor Renovada/Bosque)**

1. Abra **Transações**. Use as abas **Todas**, **Maquinetas** e **App**.
2. Exporte com **Exportar** > **Somente maquinetas**, **Somente app** ou **Todas (app + maquinetas)**.

## Resultado/estados

- Status da venda de maquineta: **Aprovado**, **Pendente**, **Recusado**, **Estornado** (a coluna pode mostrar o detalhe do status da adquirente).
- **LUCRO LÍQUIDO**: valor líquido da venda física para você, depois das taxas.
- **MÉTODO**: Pix, Cartão ou Débito; para crédito parcelado aparece "Cartão Nx".
- A venda aprovada entra no seu saldo; estorno e chargeback seguem as mesmas regras de qualquer transação.

## Regras e limites

- Uma venda de maquineta é identificada por terminal/origem (ex.: marcação "[ORIGEM:MAQUINETA]", "Terminal:" ou "Maquineta" na descrição); isso identifica o canal físico, mas não define a plataforma. A plataforma da venda vem da marca gravada na transação (por exemplo, terminal "POS-RENOVADA" com plataforma RENOVADA conta só para a RENOVADA).
- As taxas de venda física (canal POS, "Maquineta: Sim") vêm da política financeira da plataforma/conta e da tabela sincronizada da adquirente, por modalidade (Pix, débito, crédito) e parcela (1 a 12x); não há valor fixo único. As taxas físicas incidem sobre o valor original. Não há cashback em venda física. (Constantes antigas de 9% só valem para histórico.)
- A consulta usa apenas a plataforma autenticada e seu dono atual; se a plataforma ou o dono estiver inativo, a lista fica vazia.
- Consultar o histórico de maquinetas não altera dono, transações ou carteira.
- Sincronização do histórico é ação administrativa (rota admin) e não cria saldo duplicado.
- O vendedor vê o líquido, não o custo da adquirente.

## Erros e mensagens comuns

| Mensagem                    | Causa                                                       | Solução                                                 |
| --------------------------- | ----------------------------------------------------------- | ------------------------------------------------------- |
| "Erro ao sincronizar: ..."  | Falha ao buscar histórico na adquirente.                    | Tentar de novo; escalar.                                |
| Lista vazia                 | Plataforma/dono inativo, filtros restritivos ou sem vendas. | Limpar filtros; escalar se achar que há vendas.         |
| Venda física sem plataforma | Descrição sem marca da plataforma.                          | Pedir ao admin para associar a plataforma da transação. |

## Perguntas frequentes

**P: Minhas vendas da maquineta não aparecem. O que faço?**
R: Veja Transações > aba Maquinetas. Se faltar histórico, peça sincronização ao suporte (a sincronização é administrativa).

**P: Qual taxa é cobrada na maquineta?**
R: Depende da política financeira da sua plataforma/conta, por modalidade e parcela. Consulte em Plataformas > Taxas, juros e simulação (canal Maquineta: Sim) ou veja o líquido na própria venda.

**P: A venda da maquineta entra no meu saldo?**
R: Sim, quando aprovada, como qualquer venda, já líquida de taxas.

**P: O que é NSU?**
R: Número sequencial único da operação na adquirente, útil para conciliar com o comprovante da maquineta.

**P: Por que a venda física aparece em outra plataforma?**
R: A plataforma é a marca gravada na transação. Só o admin pode corrigir.

**P: Posso cobrar parcelado na maquineta?**
R: Sim; o parcelamento aparece como "Cartão Nx" e tem taxa por parcela.

## Quando escalar para humano

- Vendas físicas ausentes ou duplicadas.
- Maquineta nova que precisa ser vinculada.
- Plataforma errada na venda física.
- Dúvida sobre taxa diferente da esperada.

## Lacunas/incertezas

- O código mostra a página Maquinetas apenas para admin de contas Renovada na barra lateral; a regra de quem é considerado dono de maquinetas Bosque/Renovada vem do cadastro.
- Percentuais exatos de venda física dependem da política financeira vigente; não foram afirmados aqui.
- Prazo de recebimento (liquidação) de vendas físicas não está definido no código lido.
