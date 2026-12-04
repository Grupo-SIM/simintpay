---
id: afiliados-indicacao-de-contas-legado
titulo: Programa de indicação de contas (menu Afiliados, link de cadastro com ref)
persona: afiliado
area: produtos-vendas
palavras_chave:
  [
    afiliados menu,
    indicar contas,
    link de indicação,
    ref cadastro,
    contas indicadas,
    total ganho,
    extrato de comissão,
    comissão sobre taxa,
    programa de indicação,
    código de indicação,
    creditada,
    revertida,
  ]
fontes:
  - frontend/src/app/(dashboard)/afiliados/page.tsx
  - frontend/src/components/layout/sidebar.tsx
  - backend/src/presentation/controllers/afiliados.controller.ts
  - backend/src/presentation/controllers/admin-afiliados.controller.ts
  - backend/src/application/services/affiliate-commission.service.ts
  - docs/afiliados.md
---

# Programa de indicação de contas (menu Afiliados)

**Objetivo**: explicar a página **Afiliados** do menu, que é o programa de **indicar novas contas** à SimIntPay. É independente dos afiliados por oferta/plataforma.

> Atenção: este programa usa o link de cadastro com `?ref=`. Os afiliados de venda (código `aff`) estão em `afiliados-configurar-oferta-plataforma`. Estado: ativo no código, mas só para contas marcadas como afiliadas por um administrador master.

## Pré-requisitos

- Conta marcada como **afiliada** pelo módulo master (o item **Afiliados** do menu só aparece para elas).

## Passo a passo

1. Menu lateral **Afiliados** (`/afiliados`; quem não é afiliado é redirecionado ao painel).
2. Em **Seu link de indicação**, clique em **Copiar** (toast "Link copiado"). O link é `/cadastro?ref=SEU_CÓDIGO`.
3. Compartilhe o link. Quem se cadastrar por ele aparece em **Contas indicadas** (**Nome**, **E-mail**, **Desde**).
4. Cards: **Contas indicadas** (quantidade) e **Total ganho**.
5. **Extrato de comissão**: **Data**, **Valor**, **Status** (**Creditada** ou **Revertida**).

## Resultado/estados

- **Creditada**: comissão paga na carteira.
- **Revertida**: comissão debitada por estorno/chargeback da venda que a gerou.
- Vazios: "Nenhuma conta indicada ainda." / "Nenhuma comissão gerada ainda."

## Regras e limites

- Quem decide ser afiliado e o percentual de comissão é o administrador master (`isAffiliate` e percentual por afiliado).
- A comissão é um percentual da **taxa de plataforma** da venda do indicado (não do líquido do vendedor), creditada uma vez por transação.
- Estorno/chargeback reverte a comissão; estorno parcial reverte proporcionalmente.
- É independente de coprodução e dos afiliados por oferta.

## Erros e mensagens comuns

- "Erro ao carregar seus dados de afiliado." / "Não foi possível carregar seus dados de afiliado." -> **Tentar novamente**.
- "Somente o módulo master pode gerenciar afiliados" (administração).

## Perguntas frequentes

**Como viro afiliado?** Apenas um administrador master habilita e define a comissão; peça ao suporte.

**Onde pego meu link?** Em **Afiliados** > **Seu link de indicação** > **Copiar**.

**Qual a diferença para o afiliado de oferta?** Aqui você indica contas novas à plataforma; o afiliado de oferta ganha em vendas de um produto específico.

**Minha comissão foi revertida.** A venda que a originou foi estornada ou contestada.

**Quanto ganho?** O percentual definido para você pelo administrador sobre a taxa de plataforma dessa venda.

## Quando escalar para humano

- Pedido para virar afiliado ou mudar percentual.
- Indicado cadastrado sem aparecer na lista.

## Lacunas/incertezas

- O texto de regras aponta que esse programa convive com o novo; não confirmei se novos cadastros ainda são aceitos com `?ref=`.
