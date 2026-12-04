---
id: order-bump
titulo: Order bump (oferta especial adicionada ao pedido)
persona: comprador
area: checkout / ofertas extras
palavras_chave:
  - order bump
  - oferta especial
  - adicione ao seu pedido
  - adicionar item extra
  - remover item do pedido
  - por que o valor aumentou
  - quero tirar o item adicional
  - condições disponíveis só nesta compra
fontes:
  - checkout/src/components/ofertas/OrderBumpCard.tsx
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/lib/offer-checkout-model.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - docs/business-rules.md
---

# Order bump (oferta especial no pedido)

**Objetivo**
Explicar o bloco "Adicione ao seu pedido": o que é, como adicionar/remover e quando não está disponível.

**Pré-requisitos**

- A oferta precisa ser **avulsa** (pagamento único). Em assinatura não há order bump.
- O vendedor precisa ter configurado ao menos um item extra (até 5 por oferta).

## Passo a passo

1. Na tela do checkout, depois da forma de pagamento (etapa 3 no computador), aparece o bloco **"Adicione ao seu pedido"** com o subtítulo **"Condições disponíveis só nesta compra"**.
2. Cada item aparece num cartão com o selo **"Oferta especial"**, nome, descrição, imagem e preço (`+ R$ X`). Se há preço original maior, ele aparece riscado e um selo de desconto como **"−67%"**.
3. Toque em **+ Adicionar** para incluir. O botão muda para **✓ Adicionado** e a moldura do cartão fica destacada.
4. O total e o resumo do pedido são recalculados (linha `+ Nome do item`), e o contador de itens passa a mostrar "2 itens" (ou mais).
5. Para remover, toque em **✓ Adicionado** de novo.
6. Prossiga para pagar normalmente.

## Resultado/estados

- Itens adicionados entram **na mesma cobrança** que o produto principal (um único PIX, uma única compra no cartão).
- Os botões ficam desabilitados enquanto o preço é recalculado, durante o envio do pagamento e depois que o PIX/boleto é gerado.
- Na tela de sucesso, os itens extras são entregues junto com o principal (no mesmo e-mail de acesso).

## Regras e limites

- Só **BUMP** aparece nesta tela. Upsell e downsell são outra coisa, mostrados **depois** que o pedido principal é pago (ver `funil-upsell-downsell`).
- Order bump **não** é aceito com **boleto** (o servidor recusa).
- Order bump **não** existe em assinaturas.
- Só vale item ativo, do mesmo vendedor, avulso e não expirado; caso contrário o servidor responde "Order bump indisponível".
- O desconto exibido (preço riscado e selo %) é apenas visual: o valor cobrado é o preço atual do item.
- Se um cupom estiver aplicado, o desconto incide sobre o total da venda (oferta mais bumps) antes das taxas.
- Depois de gerar o PIX o valor fica fechado e não dá mais para adicionar ou remover itens.

## Erros e mensagens comuns

| Mensagem exata                                                             | Causa                                                        | Solução                                               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------- |
| "Order bump indisponível"                                                  | Item extra foi desativado, expirou ou não pertence à oferta. | Desmarcar o item e finalizar; ou recarregar a página. |
| "Boleto não aceita order bumps nem upsell/downsell; escolha PIX ou cartão" | Item extra marcado junto com boleto.                         | Remover o item ou trocar a forma de pagamento.        |
| "Não foi possível calcular o preço. Tente novamente."                      | Falha ao recalcular o total após adicionar/remover.          | Tocar em "Tentar calcular novamente".                 |

## Perguntas frequentes

**Pergunta:** O que é "Oferta especial" no meio do checkout?
**Resposta:** É um produto extra opcional do mesmo vendedor, vendido com condição especial só durante esta compra. Só é cobrado se você tocar em "+ Adicionar".

**Pergunta:** Sem querer adicionei um item. Como tiro?
**Resposta:** Toque no botão "✓ Adicionado" do mesmo cartão. O total volta ao valor anterior. Faça isso antes de gerar o PIX ou pagar.

**Pergunta:** Tirei o item depois de gerar o PIX. O valor mudou?
**Resposta:** Não; depois de gerado, o PIX tem o valor fechado. Para mudar, é preciso recarregar o link e fazer um novo pedido.

**Pergunta:** O item extra vem em outro e-mail ou outra cobrança?
**Resposta:** Vem na mesma cobrança e a entrega do item principal e dos extras ocorre no mesmo e-mail de acesso.

**Pergunta:** Por que não aparece "Adicione ao seu pedido"?
**Resposta:** Porque o vendedor não configurou itens extras, ou a oferta é uma assinatura.

**Pergunta:** Posso pagar boleto com item extra?
**Resposta:** Não. Para boleto o item extra precisa ser removido; ou pague com PIX/cartão.

## Quando escalar para humano

- Cobrado por item extra que o comprador diz ter removido antes de pagar.
- Item extra pago e não entregue no e-mail de acesso (a entrega é feita pelo vendedor/plataforma; confirmar com o vendedor primeiro).

## Lacunas/incertezas

- O limite de 5 order bumps e a regra do preço original vêm de `docs/business-rules.md`; não foi encontrada no checkout uma mensagem específica quando o limite é excedido (isso é validado no painel do vendedor).
