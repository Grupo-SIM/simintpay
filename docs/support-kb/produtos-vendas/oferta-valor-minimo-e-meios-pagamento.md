---
id: oferta-valor-minimo-e-meios-pagamento
titulo: Valor mínimo da oferta e meios de pagamento aceitos
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    valor mínimo,
    preço mínimo,
    o valor mínimo é,
    piso,
    quanto posso cobrar,
    menor valor,
    meios de pagamento,
    PIX,
    cartão de crédito,
    cartão de débito,
    boleto,
    parcelas,
    12x,
    adquirente não suporta,
    taxa mínima,
    14,
    99,
  ]
fontes:
  - backend/src/modules/offer/offer-minimum.ts
  - backend/src/modules/offer/offer.validator.ts
  - backend/src/modules/offer/offer.service.ts
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - docs/business-rules.md (Valor mínimo de ofertas; Painel do cliente)
---

# Valor mínimo da oferta e meios de pagamento aceitos

**Objetivo**: entender por que o sistema recusa certos valores ("O valor mínimo é R$ ...") e quais meios de pagamento e parcelas cada oferta aceita.

## Pré-requisitos

- Estar criando ou editando uma oferta (`/ofertas/criar` ou `/ofertas/[id]/editar`).

## Passo a passo

1. Na seção **Preço e pagamento**, preencha **Valor** em reais.
2. Em **Meios de pagamento aceitos**, ligue/desligue **PIX**, **Cartão de crédito**, **Cartão de débito**, **Boleto**.
3. Em **Máximo de parcelas (crédito)** escolha de 1x a 12x (campo só habilitado com crédito ligado).
4. Clique em **Salvar**. Se o valor estiver abaixo do piso, aparece a mensagem de erro "O valor mínimo é R$ X,XX" e o campo **Valor** fica marcado.

## Resultado/estados

- Valor aceito: a oferta é salva. Valor abaixo do piso: nada é salvo.

## Regras e limites

- **Não existe valor mínimo fixo** para ofertas. O piso é calculado a cada criação e a cada edição de valor: é o **menor valor, à vista (1x) no canal online, em que o líquido do vendedor é positivo e a margem da SimIntPay não é negativa**, considerando o custo da adquirente (fixo + percentual) e a taxa SimIntPay da política financeira da plataforma.
- Com vários meios ligados vale o **maior piso entre eles**, arredondado para **reais inteiros** (para cima).
- Meio sem custo ou sem política configurados não impõe piso (mínimo de R$ 0,01).
- Exemplo do código/regra de negócio: boleto com custo fixo de R$ 4,49 e margem de R$ 5,50 resulta em piso de R$ 10. Desligar o meio mais caro (ex.: boleto) pode baixar o piso.
- Para os produtos legados (links/planos antigos) o mínimo era R$ 14,99; **não vale para ofertas**.
- Parcelamento: inteiro de 1 a 12; maior que 1 só com **Cartão de crédito**; o adquirente pode ter limite menor.
- Débito, PIX e boleto sempre são 1x.
- Recorrência por cartão exige cartão aceito; **boleto não é aceito em oferta recorrente**.
- Boleto: ver `oferta-boleto`.
- Os meios aceitos precisam ser suportados pelo adquirente da plataforma da oferta.

## Erros e mensagens comuns

- "O valor mínimo é R$ 10,00" (o número varia) -> valor abaixo do piso -> aumentar o valor ou remover um meio mais caro.
- "Informe ao menos um meio de pagamento" / "Selecione ao menos uma forma de pagamento." -> nenhum meio.
- "Meios de pagamento inválidos: ..." -> valor fora de PIX/CREDIT_CARD/DEBIT_CARD/BOLETO (erro de integração).
- "Meios não suportados pelo adquirente: ..." -> o adquirente daquela plataforma não faz esse meio.
- "Parcelamento só é permitido com cartão de crédito".
- "Parcelamento máximo do adquirente é Nx".
- No checkout: "Esta oferta não aceita pagamento via ..." -> comprador tentou um meio desligado.

## Perguntas frequentes

**Por que não consigo cobrar R$ 5,00?** Porque o valor não cobre o custo do meio de pagamento e a margem mínima; a mensagem "O valor mínimo é ..." diz o piso exato.

**O valor mínimo é R$ 14,99?** Esse era o mínimo dos produtos antigos. Em ofertas o piso é calculado conforme taxas e meios aceitos.

**Como baixar o valor mínimo?** Tirando meios de pagamento mais caros (o piso é o maior entre os meios ligados) ou, no caso de administrador, ajustando a política da plataforma.

**Posso aceitar só PIX?** Sim, desligue os demais.

**Posso aceitar cartão em 12x?** Sim, com crédito ligado e **Máximo de parcelas (crédito)** em 12x, se o adquirente suportar.

**Quem paga os juros do parcelamento?** Segue a política financeira da plataforma/conta (juros podem ser repassados ao comprador); este fluxo não altera isso.

## Quando escalar para humano

- Piso que parece errado em relação às taxas contratadas.
- Pedido para mudar taxas ou política financeira (área administrativa/financeira).
- "Meios não suportados pelo adquirente" em plataforma que deveria suportar.

## Lacunas/incertezas

- O piso depende de tabelas de custo da adquirente e política por plataforma que não são visíveis ao vendedor; suporte não consegue prever o número sem tentar salvar.
