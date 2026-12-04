---
id: oferta-boleto
titulo: Vender por boleto em uma oferta
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    boleto,
    vencimento do boleto,
    boleto vence,
    endereço do comprador,
    boleto sem vencimento,
    vencimentoDias,
    cobrança por boleto,
    gerar boleto,
    dias para vencer,
    boleto em assinatura,
    boleto com order bump,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/components/OfferFormScreen.tsx
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - backend/src/modules/offer/offer.validator.ts
  - backend/src/modules/offer/offer-boleto-address.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - docs/business-rules.md (Vencimento opcional de boletos)
---

# Vender por boleto em uma oferta

**Objetivo**: aceitar boleto bancário na oferta e configurar o prazo de vencimento.

> O antigo produto "Boleto" agora é um meio de pagamento comum da oferta. No **Modelo rápido** existe o atalho **Boleto** ("Cobrança única por boleto.").

## Pré-requisitos

- Oferta de **compra única** (recorrente não aceita boleto).
- Adquirente da plataforma da oferta que suporte boleto.

## Passo a passo

1. **Ofertas** > **Criar oferta** (ou editar).
2. Em **Preço e pagamento**, ligue o interruptor **Boleto**.
3. Aparece o campo **Vencimento do boleto** (ajuda: "Prazo em dias, contado a partir da emissão de cada boleto gerado para uma compra desta oferta. Não é a validade da oferta. Informe de 0 a 90 dias; zero significa ausência de prazo configurado.").
4. Preencha de 0 a 90 (ex.: 3). Vazio = padrão (3 dias na criação; na edição mantém o valor existente).
5. Leia o aviso: "O comprador precisará informar o endereço completo."
6. **Salvar**.

## Resultado/estados

- No checkout, o comprador informa CEP, rua, número, bairro, cidade e UF; o boleto é gerado e vence em N dias contados da emissão.
- Com vencimento 0, o boleto é emitido sem prazo configurado (a data final, se houver, é a que a adquirente devolver).
- O boleto é liquidado, expira ou falha pelos mesmos eventos de pagamento das demais cobranças.

## Regras e limites

- Vencimento: inteiro de 0 a 90 dias.
- A oferta com boleto marca internamente que exige o endereço do comprador.
- **Boleto não aceita order bump, upsell nem downsell**: o comprador precisa escolher PIX ou cartão para comprar com funil.
- **Boleto não é aceito em oferta recorrente.**
- As taxas do boleto seguem a modalidade BOLETO da política financeira da plataforma; o valor mínimo da oferta considera o custo do boleto (ver `oferta-valor-minimo-e-meios-pagamento`).
- Boleto é sempre à vista (1x).

## Erros e mensagens comuns

- "O vencimento do boleto deve ficar entre 0 e 90 dias." (painel) / "Vencimento do boleto (boletoDueDays) deve ser um inteiro de 0 a 90 (0 = sem vencimento)" (API) -> prazo inválido.
- "Para boleto é obrigatório o endereço completo (CEP, rua, número, bairro, cidade e UF)." (comprador) -> faltou algum dado de endereço (CEP com 8 dígitos e UF com 2 letras).
- "Boleto não aceita order bumps nem upsell/downsell; escolha PIX ou cartão" (comprador).
- "Ofertas recorrentes não aceitam boleto; ..." (comprador, em assinatura).
- "O valor mínimo é R$ ..." -> boleto costuma elevar o piso por causa do custo fixo.

## Perguntas frequentes

**Quantos dias o boleto fica válido?** O que você configurar em **Vencimento do boleto** (0 a 90). Sem configurar, 3 dias.

**O que significa vencimento 0?** Nenhum prazo configurado; o sistema não manda prazo à adquirente.

**Meu comprador não consegue pagar boleto junto com o order bump.** É regra: boleto não aceita bump/upsell/downsell.

**Dá para ter boleto em assinatura?** Não. Use cartão ou PIX.

**Por que o valor mínimo subiu quando liguei o boleto?** Porque o piso é o maior entre os meios aceitos e o boleto tem custo fixo.

**O comprador precisa preencher endereço?** Sim, sempre para boleto.

## Quando escalar para humano

- Boleto gerado com vencimento diferente do configurado.
- Boleto pago e venda não liquidada.
- Adquirente "não suporta" boleto em plataforma que deveria.
