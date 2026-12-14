# Plano: múltiplos produtos por oferta (Product)

## Context

Hoje `Offer` é ao mesmo tempo o que se vende e o que se entrega (`Offer.fulfillment` JSON: arquivos, e-mail, redirect, imagem, `bumps`). Para vender vários itens é preciso criar uma oferta por item e ligá-las por `fulfillment.bumps`. Queremos uma entidade `Product` (item entregável) que uma oferta ou funil combine em N itens, com preço e indicador de desconto ("de") editáveis por vínculo. Um produto pode estar em várias ofertas e funis. Criar a oferta com um produto inexistente cria o produto automaticamente.

Decisões do usuário: Produto = item entregável novo; preço da oferta = soma dos itens; migrar ofertas existentes para 1 produto por oferta; escopo backend + painel + checkout.

Regra de entrega nova: **um pedido com N produtos entregáveis recebe 1 único e-mail**, com todos os arquivos e textos. Isso já é o comportamento de hoje (`once(charge.id,'email')` + `buildDelivery` junta principal e bumps), então o modelo novo deve preservá-lo.

## Modelo (backend/prisma/schema.prisma)

- `Product`: id, ownerUserId, name, description, imageUrl, files (JSON), emailBody, redirectUrl, isActive, timestamps. Dono = mesmo titular financeiro da oferta (`resolveFinancialOwner`).
- `OfferProduct` (vínculo): offerId, productId, `amountCents` (preço do item, editável), `originalAmountCents?` (indicador de desconto, > amountCents), position. Único por (offerId, productId).
- `Offer.amountCents` passa a ser derivado: soma dos `OfferProduct.amountCents` (recalculado em toda escrita; piso `offerMinimumCents` continua valendo sobre o total).
- Funil: os itens BUMP/UPSELL/DOWNSELL deixam de apontar para outra `Offer` e passam a apontar para `Product` com preço próprio. Nova tabela `OfferFunnelItem` (offerId, productId, role, amountCents, originalAmountCents, headline, countdownSeconds, isActive, position). Limites mantidos: 5 BUMP, 1 UPSELL, 1 DOWNSELL, downsell exige upsell. Por isso o mesmo produto aparece em vários funis com preços diferentes.
- `Charge.snapshot.items` ganha `productId` por item; a entrega lê o snapshot, então vendas antigas seguem intactas.

## Backend (backend/src/modules/offer)

- Novo `product/` (módulo): CRUD de produtos, upload de arquivos/imagem (reaproveitar `offer-assets.service.ts`), listagem por dono.
- `offer.service.ts` / `offer.dto.ts` / `offer.validator.ts`: `products: [{ productId? , name?, amountCents, originalAmountCents? }]`. Item sem `productId` cria o `Product` na mesma transação (criação automática). Item com `productId` valida posse. Total = soma. Reaproveitar `generateOfferCode`, `offerMinimumCents`, `createWithCoproduction`.
- `offer-fulfillment.ts`: parar de ler bumps/arquivos de `Offer.fulfillment`; ler `Product`. Manter leitura legada só para charges antigas sem `productId`.
- `offer-fulfillment.service.ts` `buildDelivery`: montar uma única `LinkDelivery` com arquivos e seções de e-mail de todos os produtos do pedido (principal + bumps), título agregado, `items` com um registro por produto. `deliver()` continua com marcador `once(charge.id,'email')`, garantindo 1 e-mail por pedido. Upsell/downsell seguem como cobrança filha com e-mail próprio, como hoje.
- `offer-checkout.service.ts` / `offer-pricing.ts`: preço do principal = soma dos itens; bumps vêm de `OfferFunnelItem`; selo de desconto = soma dos "de" quando todos maiores que o preço, nunca altera o valor cobrado. Cupom, coprodução e afiliados continuam incidindo sobre o total.
- Migração (`prisma/migrations`, SQL manual): para cada `Offer`, criar 1 `Product` (arquivos, imagem, e-mail, redirect de `fulfillment`) + 1 `OfferProduct` com o preço atual; converter cada `fulfillment.bumps` em `OfferFunnelItem` apontando para o produto da oferta referida, copiando headline/"de"/cronômetro. Não executar contra banco remoto (local boundary).
- Regenerar SDK (skill `backend-endpoint-sdk`); endpoints novos em `/produtos` e campo `products` em `/ofertas`.

## Painel e checkout

- Painel: tela de produtos (lista, criar/editar, arquivos, imagem); formulário de oferta passa a ter lista de itens com seletor "produto existente ou novo", preço e "de" editáveis, total calculado; editor de funil escolhe produtos com preço e "de" por item. Strings em todos os locales (`frontend/src/i18n/locales/`, ordem alfabética); sem `<input type=number>` nativo.
- Checkout: exibir os itens da oferta, preço total e selo de desconto; bumps/upsell/downsell lidos do funil novo; prévia `postMessage` ajustada. Seguir skill `ui-screenshot-validation` e `tanstack-route-files` para rotas novas.

## Docs e plano

- Atualizar `docs/business-rules.md` (seção "Funil de ofertas" e entrega: 1 e-mail por pedido).
- Registrar como `plans/0031-multiplos-produtos-por-oferta.md` (próximo número livre após 0030) ao sair do modo de plano, atualizando o progresso a cada etapa.
- Commits atômicos por pacote (`feat(backend)`, `feat(frontend)`, `feat(checkout)`), trailer Co-authored-by Claude, sem push, trabalho em worktree (skill `task-worktree`).

## Verificação

- `backend/tests`: novo `offer-products.integration.test.ts` cobrindo criação com produto novo (auto-criado), reuso do mesmo produto em 2 ofertas/funis com preços distintos, soma e piso, e **pedido com 5 produtos entregáveis gera exatamente 1 e-mail com os 5 materiais** (reenvio do evento não duplica). Ajustar `offer.integration.test.ts`, `offer-checkout.integration.test.ts` e `offer-fulfillment*.test.ts`.
- Teste de migração em banco descartável: oferta com bumps antiga vira produtos + itens de funil e entrega idêntica.
- Runner `scripts/test-runner.ts` (Postgres descartável). Validação de tipos/lint apenas pelo hook de pré-commit.
- Interface: screenshots do painel e do checkout com 1 e com vários produtos.

## Status
Código completo (backend, painel, checkout, migração, docs). Pendente de validação pelos desenvolvedores: capturas de tela do painel e do checkout (skill `ui-screenshot-validation`), teste manual do fluxo ponta a ponta e aplicação da migração `20261214120000_products_per_offer` nos bancos remotos (não executada). Fora de escopo: reatribuir titular de oferta não move os produtos; seletor de produtos do painel carrega até 100 itens.
