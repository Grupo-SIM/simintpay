---
id: transacao-detalhe
titulo: Detalhes da transação (valor, taxas, líquido, participação, comprador e itens)
persona: vendedor
area: financeiro
palavras_chave:
  - detalhe da venda
  - abrir transação
  - quanto recebi da venda
  - quais taxas foram cobradas
  - total de taxas
  - lucro prejuízo
  - líquido da venda
  - minha parte coprodução
  - comissão afiliado na venda
  - dados do comprador
  - pix copia e cola da venda
  - valor estornado
  - saldo restante
fontes:
  - frontend/src/app/(dashboard)/transacoes/[id]/page.tsx
  - frontend/src/components/transactions/NetChainCard.tsx
  - frontend/src/components/transactions/ParticipationsDetailCard.tsx
  - frontend/src/features/transacoes/participations.ts
  - backend/src/application/use-cases/transactions/get-transaction-details.use-case.ts
  - docs/business-rules.md
---

# Detalhes da transação

## Objetivo

Entender uma venda por dentro: quanto o comprador pagou, quanto foi descontado de taxas, quanto sobrou para você e como foi dividido entre coprodutores e afiliados.

## Pré-requisitos

- Estar logado e ter vínculo com a venda (dono, coprodutor ou afiliado).

## Passo a passo

1. Em **Transações** (`/transacoes`) clique na linha da venda. A rota é `/transacoes/<código>`.
2. A página **Detalhes da transação** ("Veja os dados completos da operação") mostra no topo: **Plataforma**, **Data de criação**, **Total da venda**, **Total de taxas** e **Lucro/Prejuízo** (que vira **Líquido da venda** quando há divisão com coprodutores/afiliado).
3. Quando há coprodução/afiliação, aparecem os cartões **Do total da venda à sua parte** (Total da venda, Taxas, líquido, Pago a coprodutores, Comissão de afiliado, sua parte), **Coprodução** (Sua parte, Pago a coprodutores, Comissão de afiliado, Restou para você, Situação) e o cartão de afiliação.
4. Cartão **Detalhes do pagamento**: **Pagamento no** (Pix, Boleto, Cartão de débito, Cartão de crédito), **Data do pagamento** (ou "Não pago"), **Valor estornado** e **Saldo restante** (se houve estorno) e **Chave copia e cola** para Pix.
5. Cartão **Detalhes do comprador**: **Nome**, **Documento**, **Telefone** (com atalho para WhatsApp), **E-mail**, cada um com botão de copiar.
6. Cartão **Itens do pedido**: quantidade, nome e valor de cada item.
7. Botão de seta no topo (ou **Voltar para Transações** em caso de erro) volta à lista.

## Resultado/estados

- **Situação** da participação de coprodução: **Creditada** (já no seu saldo), **Em mediação** (valor retido por disputa) e **Estornada** (revertida). Sem valor definido: **Aguardando pagamento**.
- **Data do pagamento**: "Não pago" enquanto a venda não foi paga.
- **Valor estornado** e **Saldo restante** só aparecem quando houve estorno (total ou parcial).

## Regras e limites

- O vendedor só vê o universo SimIntPay: total da venda, taxas totais, líquido, estorno, comprador e itens. Custo da adquirente (MDR), 3DS, margens e lucro master são exclusivos do administrador e nunca aparecem para o vendedor. Admin também vê **Código da transação**, **Código externo**, **Adquirente** e **Status 3DS**.
- O **Lucro/Prejuízo** do vendedor é o líquido da venda (total menos taxas SimIntPay).
- Venda dividida: o "Líquido da venda" é só a base de cálculo, não é o seu ganho. A mensagem na tela diz "Base de cálculo, não é o seu ganho. Veja a sua parte abaixo."
- Afiliado sem coprodução vê apenas a própria comissão; os cartões de taxas, comprador e Pix ficam ocultos.
- Participações são pagas do líquido após taxas: comissão do afiliado vem do líquido do dono; coprodutores recebem percentual do líquido (em Delivery, só dos itens, não do frete).
- Estorno parcial mantém a venda "Aprovada" e reduz o líquido apenas na parte estornada.
- O botão **Estornar na adquirente** só aparece para administrador.
- Datas da Dom (adquirente) são exibidas no horário de Brasília.

## Erros e mensagens comuns

| Mensagem                                                                          | Causa                                            | Solução                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------- |
| "Ops! Ocorreu um erro" + "Não foi possível carregar os detalhes desta transação." | Falha ao carregar.                               | Voltar e abrir de novo; recarregar a página.    |
| "Transação <código> não encontrada."                                              | Código inexistente ou sem vínculo com sua conta. | Conferir o código na lista de Transações.       |
| "Não pago"                                                                        | Pagamento ainda não confirmado.                  | Aguardar o pagamento do comprador (Pix/boleto). |

## Perguntas frequentes

**P: Quanto eu recebi dessa venda?**
R: Veja o campo Lucro/Prejuízo (líquido). Se há coprodução ou afiliado, veja o cartão "Do total da venda à sua parte", que mostra o que sobrou para você.

**P: Por que o líquido é menor que o valor da venda?**
R: O líquido desconta as taxas SimIntPay (campo Total de taxas). Parcelamento com juros repassados ao comprador também influencia o total pago.

**P: Não consigo ver o custo da adquirente/MDR.**
R: Esses dados são internos e restritos ao administrador. Você vê só o total de taxas cobradas de você.

**P: O que significa "Em mediação" na coprodução?**
R: O comprador abriu disputa; sua parte fica retida até a conclusão.

**P: Onde está o código Pix copia e cola?**
R: Em "Detalhes do pagamento" > "Chave copia e cola", só para vendas Pix que tenham o código disponível.

**P: Posso estornar essa venda pelo painel?**
R: Não. O estorno pela SimIntPay só é feito pelo administrador (botão "Estornar na adquirente"). Veja o arquivo de estorno/mediação.

## Quando escalar para humano

- Valores do detalhe que não batem com o saldo ou extrato.
- Venda paga não marcada como paga.
- Divisão de coprodução/afiliado diferente do acordado.
- Pedido de estorno.

## Lacunas/incertezas

- Os rótulos de taxas "Adquirente / Margem / Cashback" aparecem somente para admin.
- Em vendas antigas, taxas fixas e cashback podem ser mostradas com valores padrão da tela quando o dado não existe.

## Notas técnicas

- `GET /transacoes/:id`. Campos de coprodução/afiliação trazem role (OWNER, COPRODUCER, AFFILIATE) e state (AVAILABLE, LOCKED, REVERSED).
