---
id: afiliado-ver-comissoes
titulo: Como o afiliado vê código, link e comissões das vendas indicadas
persona: afiliado
area: produtos-vendas
palavras_chave:
  [
    afiliado,
    minha comissão,
    meu código de afiliado,
    meu link de afiliado,
    comissão pendente,
    comissão creditada,
    comissão revertida,
    renovação,
    quanto ganhei como afiliado,
    não recebi comissão,
    vendas indicadas,
  ]
fontes:
  - frontend/src/components/affiliates/AffiliateReceipts.tsx
  - frontend/src/components/affiliates/AffiliationDetailCard.tsx
  - frontend/src/app/(dashboard)/relatorio/components/UnifiedReports.tsx
  - backend/src/modules/affiliate/affiliate.service.ts
  - backend/src/modules/affiliate/affiliate-settlement.ts
  - docs/afiliados.md
---

# Como o afiliado vê código, link e comissões

**Objetivo**: o afiliado de uma oferta/plataforma consulta seu código, link e o que já ganhou.

## Pré-requisitos

- Ter sido adicionado como afiliado por e-mail pelo dono da oferta/plataforma, com conta cliente aprovada.

## Passo a passo

1. Menu **Relatórios** (`/relatorio`). A seção **Afiliado** só aparece se você tem alguma afiliação.
2. Na seção, para cada plataforma/oferta aparecem seu **código** e botões **Copiar código** e **Copiar link** (o link só existe se a plataforma configurou um link base).
3. Os cards mostram: **Vendas**, **Pendente**, **Creditada**, **Revertida**. Os filtros do relatório (período, plataforma, meio de pagamento) valem para eles.
4. Em **Transações**, a venda indicada aparece somente leitura; o detalhe mostra **Sua comissão** (ou "Calculada na aprovação"), **Situação** e **Origem** (Primeira venda ou Renovação).
5. Para vender com seu código, use o link com `aff=SEUCÓDIGO` (o link pronto, quando existir, já inclui).

## Resultado/estados

- **Pendente**: venda em mediação; valor bloqueado.
- **Creditada**: comissão na sua carteira ("Comissões creditadas já integram sua carteira. Somente leitura.").
- **Revertida**: venda estornada ou chargeback; o valor original é revertido.

## Regras e limites

- Você vê só a sua comissão: sem comprador, sem líquido do dono, sem coprodutores.
- Sem comissão (e sem erro): código inválido ou removido, você é o dono, ou o e-mail do comprador é o seu.
- Renovações só comissionam se o dono marcou **Todas as renovações**; senão só a primeira compra.
- A comissão é a parte inteira inferior do líquido após taxas × seu percentual (o do dono pode ser global).
- Estorno parcial reverte a comissão na mesma proporção.
- O que entra na carteira segue as regras normais de saque.

## Erros e mensagens comuns

- "Não foi possível carregar suas comissões de afiliado. ..." -> falha de carga; **Tentar novamente**.
- "Recebimentos exclusivos de clientes aprovados".
- "Página inválida".

## Perguntas frequentes

**Onde está meu código de afiliado?** Em **Relatórios**, seção **Afiliado** (botão **Copiar código**).

**Indiquei uma venda e não recebi.** Confira se o comprador usou seu código, se você ainda está na lista do dono, e se o e-mail do comprador não é o seu. Venda em mediação aparece como **Pendente**.

**A comissão vale nas renovações?** Só se o dono configurou **Todas as renovações**.

**Por que minha comissão foi "Revertida"?** A venda foi estornada ou sofreu chargeback.

**Quanto ganho por venda?** O percentual definido pelo dono (da pessoa ou global) sobre o líquido após taxas.

**Não vejo a seção Afiliado.** Ela só aparece se você tem afiliação cadastrada (ou já tem comissões).

## Quando escalar para humano

- Comissão esperada ausente depois de conferir código, lista e status.
- Valor creditado diferente do percentual combinado.

## Lacunas/incertezas

- Comissões de afiliado SimIntPay (margem) ainda não aparecem nesta seção; ficam na carteira/extrato (ver `afiliado-margem-simintpay`).
