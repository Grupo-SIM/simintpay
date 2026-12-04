---
id: cupom-voucher
titulo: Usar cupom de desconto (voucher) no checkout
persona: comprador
area: checkout / desconto
palavras_chave:
  - cupom de desconto
  - voucher
  - código promocional
  - cupom inválido
  - cupom expirado
  - onde coloco o cupom
  - cupom não funciona
  - remover cupom
  - cupom na assinatura
fontes:
  - checkout/src/components/ofertas/OfferVoucherField.tsx
  - checkout/src/lib/offer-voucher-model.ts
  - checkout/src/lib/offer-voucher-model.test.ts
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - backend/src/modules/offer/offer-checkout.service.ts
  - backend/src/application/use-cases/voucher/voucher-offer.ts
  - docs/business-rules.md
---

# Usar cupom de desconto (voucher)

**Objetivo**
Mostrar onde digitar o cupom, como o desconto é aplicado e por que um cupom pode ser recusado.

**Pré-requisitos**

- Ter um código de cupom fornecido pelo vendedor.
- O cupom é válido só para a oferta (ou ofertas) que o vendedor definiu.

## Passo a passo

1. No checkout, vá até a etapa **Pagamento** (no computador, o bloco de pagamento).
2. No topo, localize **"Cupom de desconto"** com o campo **"Tem um cupom?"**.
3. Digite o código e toque em **Aplicar** (durante a validação o botão mostra "...").
4. Se válido, o campo fica com borda verde e aparece **"Cupom aplicado com sucesso!"**. No resumo do pedido aparece a linha **"Cupom CÓDIGO"** com o valor `- R$ X` e os preços (PIX, cartão, parcelas) são recalculados já com o desconto.
5. Para tirar o cupom, toque em **Remover**.
6. Escolha a forma de pagamento e finalize normalmente.

## Resultado/estados

- Cupom aplicado: total menor, linha de desconto no resumo, parcelas voltam para 1x (reescolha as parcelas).
- Cupom recusado: texto vermelho com o motivo abaixo do campo; o desconto não é aplicado.

## Regras e limites

- **Onde incide:** o desconto sai do valor da venda (oferta mais order bumps) **antes** das taxas.
- **Validação sem gastar o cupom:** apertar "Aplicar" só consulta; o uso do cupom só é contabilizado quando o pagamento é **aprovado** (uma vez por compra). Cobrança recusada, pendente ou que falhou não consome o cupom.
- **Assinatura:** o desconto vale somente para o **primeiro ciclo**.
- **Não vale:** em oferta com **período de teste grátis** (o campo de cupom nem aparece nesse caso), em **upsell/downsell** (ofertas pós-compra) e no modo prévia do painel.
- **Não pode zerar a compra:** desconto que deixa o valor em zero é recusado ("O cupom não pode zerar a cobrança; use um desconto menor").
- Restrições do cupom definidas pelo vendedor: validade (início e fim), limite total de usos, valor mínimo do pedido, canal, e lista de ofertas em que vale.
- Depois de aplicar o cupom, o campo e o botão ficam bloqueados enquanto o PIX/boleto estiver gerado ou o pagamento estiver sendo processado.
- Limite de consultas: 20 validações por minuto por origem.

## Erros e mensagens comuns

| Mensagem exata                                                                 | Causa                                              | Solução                                           |
| ------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------- |
| "Voucher não encontrado ou inválido"                                           | Código inexistente, digitado errado ou desativado. | Conferir o código (sem espaços) com o vendedor.   |
| "Voucher ainda não está válido"                                                | Data de início do cupom ainda não chegou.          | Aguardar a data informada pelo vendedor.          |
| "Voucher expirado"                                                             | Passou da validade.                                | Pedir um cupom novo ao vendedor.                  |
| "Voucher atingiu o limite de uso"                                              | Esgotou a quantidade de usos.                      | Pedir outro cupom.                                |
| "Valor mínimo do pedido para este voucher é R$ X"                              | Pedido abaixo do mínimo do cupom.                  | Adicionar itens (order bump) ou usar outro cupom. |
| "Voucher não válido para este canal" / "Voucher não é válido para esta oferta" | Cupom não vale para esta oferta ou canal.          | Usar o cupom na oferta correta.                   |
| "O cupom não pode zerar a cobrança; use um desconto menor"                     | Desconto igual ou maior que o total.               | Falar com o vendedor.                             |
| "Cupom não vale para ofertas com período de teste"                             | Cupom em oferta com teste grátis.                  | Não usar cupom nessa oferta.                      |
| "Cupom não vale para upsell/downsell"                                          | Cupom em oferta pós-compra.                        | Não é possível.                                   |
| "Cupom inválido ou expirado"                                                   | Mensagem padrão quando a resposta não traz motivo. | Conferir com o vendedor.                          |
| "Erro ao validar cupom"                                                        | Falha de rede ao validar.                          | Tentar novamente.                                 |

## Perguntas frequentes

**Pergunta:** Onde eu digito o cupom?
**Resposta:** Na etapa de pagamento, no campo "Tem um cupom?" logo acima das formas de pagamento. Toque em Aplicar.

**Pergunta:** Meu cupom diz que é inválido, mas acabei de receber.
**Resposta:** Confira se digitou igual (maiúsculas, sem espaços) e se está usando o link da oferta certa. A mensagem exibida indica o motivo (expirado, limite, oferta diferente, valor mínimo).

**Pergunta:** O cupom vale para todas as parcelas da assinatura?
**Resposta:** Não. Em assinatura, o desconto vale só no primeiro ciclo.

**Pergunta:** Perdi o cupom se meu pagamento foi recusado?
**Resposta:** Não. O cupom só é consumido quando o pagamento é aprovado.

**Pergunta:** Por que o campo de cupom não aparece?
**Resposta:** Ele não aparece em ofertas com teste grátis. Também não existe nas ofertas pós-compra (upsell/downsell).

**Pergunta:** Posso usar mais de um cupom?
**Resposta:** O checkout aceita um cupom por pedido (o campo guarda um único código aplicado).

## Quando escalar para humano

- Cupom válido recusado repetidamente, com confirmação do vendedor de que está ativo.
- Cupom consumido sem compra aprovada.
- Desconto cobrado diferente do mostrado na tela.

## Lacunas/incertezas

- O checkout valida o cupom enviando apenas o código (sem os order bumps marcados). O servidor, na cobrança, calcula o desconto sobre oferta mais bumps. Se o comprador marcar um bump depois de aplicar o cupom, o total exibido pode divergir do cobrado; em caso de dúvida, orientar a remover e reaplicar o cupom e conferir o valor final antes de pagar.
- Não está claro no código lido se o desconto é percentual ou fixo para o comprador; o resumo sempre mostra o valor descontado em R$.
