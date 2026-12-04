---
id: afiliado-margem-simintpay
titulo: Afiliado e coprodutor SimIntPay (pagos da margem da SimIntPay)
persona: admin
area: produtos-vendas
palavras_chave:
  [
    afiliado SimIntPay,
    coprodutor SimIntPay,
    margem,
    comissão da margem,
    afiliado de margem,
    percentual SimIntPay,
    lucro SimIntPay,
    comissão paga pela SimIntPay,
  ]
fontes:
  - frontend/src/components/participations/components/PersonEditorDialog.tsx
  - frontend/src/components/participations/MarginAffiliateIndicator.tsx
  - frontend/src/features/margin-affiliates/margin-affiliates.ts
  - backend/src/modules/affiliate/margin-affiliate.service.ts
  - backend/src/modules/affiliate/margin-affiliate-settlement.ts
  - docs/afiliados.md (Afiliado e coprodutor SimIntPay)
---

# Afiliado e coprodutor SimIntPay (pagos da margem)

**Objetivo**: só administradores configuram participações pagas da **margem da SimIntPay** (não do líquido do vendedor).

## Pré-requisitos

- Administrador ativo. Vendedores comuns não veem estas opções.

## Passo a passo

1. Abra **Participações** de uma plataforma ou oferta (como admin).
2. **Adicionar pessoa** ou **Editar pessoa**.
3. Ligue **Coprodutor · SimIntPay** ("Parte da margem (taxas menos custo do adquirente).") e/ou **Afiliado · SimIntPay** ("Comissão paga da margem, fora da divisão do líquido.").
4. Defina percentuais; em **Configurações gerais**: **Percentual global dos afiliados SimIntPay** e **Comissão SimIntPay nas renovações**.
5. **Salvar**. Aparece um segundo indicador de limite da parte SimIntPay.

## Resultado/estados

- Coprodutor SimIntPay: paga em **toda** venda da plataforma/oferta, inclusive renovações.
- Afiliado SimIntPay: só paga em vendas com o código `aff` da pessoa.
- Valores creditados na carteira da pessoa; mediação bloqueia; estorno/chargeback revertem.
- A pessoa vê a venda em **Transações** (somente leitura, sem comprador nem financeiro do dono).

## Regras e limites

- Margem da venda = total pago pelo comprador − líquido do vendedor − custo realizado da adquirente. Custo desconhecido ou margem negativa: margem zero, sem comissão.
- Cada parte = parte inteira inferior de margem × percentual, congelada no primeiro crédito.
- Limite próprio: coprodutores + o afiliado mais bem pago (que não seja coprodutor) <= 100% da margem. Mensagem: "A parte SimIntPay soma X% (...) Y% acima de 100%. Reduza os percentuais SimIntPay para salvar."
- Se a mesma pessoa é coprodutora e afiliada SimIntPay, recebe uma vez só, como coprodutora ("Coprodutor e afiliado SimIntPay: a pessoa recebe uma vez só por venda, como coprodutora.").
- Não depende do limite de 100% do líquido do dono.
- Mensagens de erro ao salvar chegam prefixadas "SimIntPay: ...".

## Erros e mensagens comuns

- "SimIntPay: ..." seguido do erro de validação (e-mail, duplicidade, percentual).
- "Não foi possível carregar a configuração SimIntPay."

## Perguntas frequentes

**Isso reduz o que o vendedor recebe?** Não, sai da margem da SimIntPay.

**O afiliado SimIntPay aparece no relatório do vendedor?** Não; só o administrador configura e a própria pessoa vê a venda.

**Onde o afiliado SimIntPay vê o ganho?** Na carteira/extrato e em Transações; a seção **Afiliado** do relatório ainda não inclui esses valores.

## Quando escalar para humano

- Qualquer pedido de cliente comum para este recurso (é só administrador).

## Lacunas/incertezas

- Relatórios de lucro da SimIntPay ainda não abatem essas comissões, e `/comissoes/recebimentos` não lista as comissões de margem (pendência no documento de afiliados).
