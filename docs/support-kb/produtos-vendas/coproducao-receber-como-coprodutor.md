---
id: coproducao-receber-como-coprodutor
titulo: Como o coprodutor acompanha o que recebe
persona: coprodutor
area: produtos-vendas
palavras_chave:
  [
    coprodutor,
    minha participação,
    quanto recebi,
    participações,
    relatório coprodução,
    creditado,
    em mediação,
    estornado,
    venda de outra pessoa,
    ver vendas coproduzidas,
    meu percentual,
    saldo do coprodutor,
  ]
fontes:
  - frontend/src/components/coproduction/CoproductionReceipts.tsx
  - frontend/src/components/coproduction/CoproductionSummaryCard.tsx
  - frontend/src/components/coproduction/CoproductionBadge.tsx
  - frontend/src/app/(dashboard)/relatorio/components/UnifiedReports.tsx
  - docs/coproduction.md
  - docs/business-rules.md
---

# Como o coprodutor acompanha o que recebe

**Objetivo**: ver quanto você ganhou como coprodutor em produtos de outras pessoas.

## Pré-requisitos

- Conta cliente aprovada que foi adicionada como coprodutor por e-mail por um dono de oferta/plataforma.

## Passo a passo

1. Menu **Relatórios** (`/relatorio`).
2. Role até a seção **Participações** (tabela com **Data**, **Origem**, **Valor** e **Total**).
3. Use os filtros de período, plataforma e meio de pagamento do relatório; a tabela e o resumo respeitam esses filtros.
4. No resumo (card **Coprodução**): **Creditado**, **Em mediação**, **Estornado**.
5. Em **Transações**, as vendas em que você participa aparecem somente leitura, com o seu valor exato; em **Plataformas**, plataformas onde você é coprodutor aparecem sem configurações privadas.
6. O dinheiro creditado já está na sua carteira comum (use **Saques**/**Extrato** como de costume).

## Resultado/estados

- **Creditado** (disponível): venda concluída e valor na carteira.
- **Em mediação**: valor bloqueado enquanto a venda está em disputa.
- **Estornado**: venda estornada/chargeback; o valor original é revertido.
- Nada aparece sem participação; se a tabela diz "Nenhuma participação no período." ajuste o filtro.

## Regras e limites

- Somente leitura: o coprodutor não edita oferta, status ou exclusão.
- Não vê dados do comprador, e-mails ou percentuais de terceiros (o percentual próprio aparece quando aplicável).
- Saques anteriores não reduzem os totais históricos; o saldo para saque vem da carteira.
- Estorno e chargeback revertem mesmo que você já tenha sacado (não é limitado ao saldo atual).
- No painel, o valor aparece junto com suas métricas (vendas e receita líquida), somando apenas valores já creditados.
- Pode receber notificação de venda no navegador (ver `webhooks-notificacoes-venda`).
- Histórico anterior à configuração não gera repasse.

## Erros e mensagens comuns

- "Não foi possível carregar suas participações. ..." -> falha de carga; **Tentar novamente**.
- "Nenhuma participação no período."
- "Recebimentos exclusivos de clientes aprovados" -> conta não aprovada.

## Perguntas frequentes

**Não vejo minha participação.** Confirme que o dono salvou você como coprodutor e que as vendas são posteriores à configuração. Confira também os filtros do relatório.

**Por que o valor está "Em mediação"?** A venda está em mediação/disputa; o valor fica bloqueado até a decisão.

**Posso ver o comprador?** Não.

**Quando posso sacar?** Valores **Creditados** já fazem parte do saldo; o saque segue as regras normais de saque.

**Fui estornado depois de sacar. E agora?** O estorno reverte o valor original mesmo após o saque.

## Quando escalar para humano

- Venda concluída há tempo sem crédito da participação.
- Divergência entre o valor mostrado e o combinado.

## Lacunas/incertezas

- A posição exata da seção **Participações** dentro de **Relatórios** foi inferida do componente de relatório unificado.
