---
id: oferta-funil-order-bump-upsell
titulo: Funil da oferta - order bump, upsell e downsell
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    order bump,
    upsell,
    downsell,
    funil de vendas,
    oferta adicional,
    vender mais,
    oferta pós-compra,
    chamada em destaque,
    valor de riscado,
    cronômetro,
    contagem regressiva,
    pré-visualizar funil,
    adicionar oferta,
    aumentar ticket,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/components/OfferBumpsSection.tsx
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - backend/src/modules/offer/offer-fulfillment.ts
  - backend/src/modules/offer/offer.service.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - docs/business-rules.md (Funil de ofertas)
  - plans/done/0023-migracao-completa-para-ofertas.md
---

# Funil da oferta: order bump, upsell e downsell

**Objetivo**: oferecer outras ofertas suas junto da compra (order bump) ou logo depois do pagamento (upsell/downsell), aumentando o valor médio da venda.

## Pré-requisitos

- A oferta principal precisa ser de **compra única** (não recorrente) e não pode ser vendida por boleto no funil.
- As ofertas adicionadas precisam ser **suas**, **de compra única** e **ativas**. Crie-as antes em **Ofertas**.

## Passo a passo

1. Edite (ou crie) a oferta principal: **Ofertas** > lápis **Editar**.
2. Vá à seção **Funil** ("Ofereça outras ofertas ativas de compra única no checkout. A ordem da lista é a ordem no checkout e remover uma linha tira a oferta do funil.").
3. No campo **Adicionar oferta** (busca "Buscar oferta"), escolha uma oferta. Ela entra como **Order bump**. Se não houver candidatas aparece "Nenhuma oferta avulsa ativa disponível".
4. Em cada linha, no seletor de papel, escolha **Order bump**, **Upsell** ou **Downsell**.
5. Campos opcionais por linha:
   - **Chamada em destaque** (até 120 caracteres).
   - **Preço original (aparece riscado)**: preço antigo mostrado riscado; precisa ser **maior** que o preço atual da oferta. É só vitrine, não muda o valor cobrado.
   - **Cronômetro (segundos)**: só para upsell/downsell, de 30 a 3600. Contagem regressiva visual.
   - Interruptor **Ativo**: desliga a linha sem removê-la.
6. Setas **Subir**/**Descer** mudam a ordem; **Remover** tira do funil.
7. Botões do topo da seção: **Pré-visualizar order bump** (habilita com pelo menos um bump) e **Pré-visualizar funil** (habilita com pelo menos um upsell). A prévia não cobra.
8. **Salvar** a oferta.

## Resultado/estados

- **Order bump**: aparece no checkout depois da forma de pagamento, marcado pelo comprador; entra no preço da mesma cobrança e é entregue no mesmo e-mail.
- **Upsell** e **downsell**: oferecidos depois do pedido principal pago, em cobrança separada (à vista, uma única vez por pedido). O downsell só aparece se o upsell for recusado.
- Linha que mostra "Indisponível (inativa ou recorrente)": a oferta adicionada foi desativada ou virou recorrente.
- Nome, preço, imagem, e-mail e PDFs de cada item vêm da **própria oferta adicionada** e valem em todos os funis onde ela estiver ("Editar oferta" abre a oferta em nova aba).

## Regras e limites

- Order bump só vale para oferta principal avulsa.
- **Downsell exige um upsell** configurado.
- Uma oferta não pode aparecer duas vezes e não pode ser bump de si mesma; precisa ser do mesmo titular, avulsa e existente.
- Chamada: até 120 caracteres. Valor "de" maior que o preço da oferta. Cronômetro 30 a 3600 s, só upsell/downsell.
- Limite de itens: a regra de negócio indica até 5 order bumps, 1 upsell e 1 downsell (ver Lacunas).
- Boleto não aceita order bump nem upsell/downsell; o comprador precisa escolher PIX ou cartão.
- Cupom não vale em upsell/downsell.
- Oferta inativa ou expirada deixa de ser apresentada e é recusada na cobrança; itens já vendidos continuam sendo entregues.
- O cronômetro é só visual; não expira a oferta no servidor.
- Venda é registrada na cobrança principal (bumps) ou em cobranças filhas (upsell/downsell); o webhook de venda traz os itens (`PRINCIPAL`, `ORDER_BUMP`, `UPSELL`, `DOWNSELL`).

## Erros e mensagens comuns

- "Oferta repetida em bumps." / "Oferta repetida em bumps" -> mesma oferta duas vezes.
- "O downsell exige um upsell configurado." / "Downsell exige um upsell configurado" -> falta upsell.
- "A chamada deve ter no máximo 120 caracteres."
- "O valor "de" deve ser maior que zero." / "O valor "de" deve ser maior que o preço da oferta."
- "O cronômetro deve ficar entre 30 e 3600 segundos." / "O cronômetro vale só para upsell e downsell."
- "Uma oferta não pode ser bump de si mesma"
- "Bump deve referenciar ofertas avulsas existentes do mesmo titular"
- "O funil contém uma oferta inativa ou recorrente. Atualize as ofertas para pré-visualizar." (prévia)
- "Não foi possível carregar as ofertas do funil. Tente novamente."
- Comprador: "Order bump indisponível", "Upsell/downsell não aceita order bumps", "Pedido principal não aprovado", "Pedido principal pertence a outro comprador", "Oferta pós-compra já adquirida neste pedido", "Cupom não vale para upsell/downsell".

## Perguntas frequentes

**Qual a diferença entre order bump e upsell?** Order bump é marcado no próprio checkout e cobrado junto. Upsell é uma segunda oferta depois que o pagamento principal foi aprovado.

**Para que serve o downsell?** É uma alternativa (geralmente mais barata) mostrada só se o comprador recusar o upsell.

**Meu order bump não aparece.** Confira: oferta principal é avulsa? O bump está **Ativo**? A oferta do bump está ativa, não expirada e é de compra única? O comprador escolheu boleto (não aceita)?

**Posso colocar assinatura como order bump?** Não, só ofertas de compra única.

**O comprador recebe o PDF do bump?** Sim: o principal com bumps vai em um e-mail; upsell/downsell recebem só o material da própria oferta.

**O valor riscado muda o preço?** Não, é só apresentação (selo de desconto).

**Posso editar o preço do bump só para este funil?** Não; o preço é o da oferta do bump.

## Quando escalar para humano

- Comprador pagou um bump/upsell e não recebeu entrega.
- Funil aparece no checkout mas a cobrança falha de forma recorrente.
- Dúvida sobre limites de quantidade (ver Lacunas).

## Lacunas/incertezas

- O texto de regras de negócio (e plano 0023) cita limites de 5 order bumps, 1 upsell e 1 downsell, mas **não encontrei essa validação no código do backend nem no formulário**; o que é verificado é: sem repetição, downsell exige upsell, campos válidos. Tratar o limite como regra de produto não confirmada em código.
- Validação visual do editor de funil no dashboard e de cobrança/PIX reais ainda estava pendente segundo o plano 0023.
