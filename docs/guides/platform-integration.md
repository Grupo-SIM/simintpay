# Guia de integração de plataformas

Como ligar um sistema (marketplace, loja, SaaS) à SimIntPay. Vale para qualquer plataforma nova; o EbookSim é a referência de marketplace. Casos próprios: [Delivery](delivery-canonical-integration.md) e [vendas, eventos e links](../central-sales-api.md).

## Divisão de responsabilidades

| Fica na SimIntPay                              | Fica na plataforma                                                |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| Preço, "de", parcelas, meios de pagamento      | Dados do domínio (no EbookSim: editora, categoria, vídeo, autor…) |
| Produto entregável: arquivos, e-mail de acesso | Vitrine, busca, avaliações, biblioteca do comprador               |
| Oferta, order bump, upsell e downsell          | Vínculo entre o item do domínio e os ids da SimIntPay             |
| Checkout, cobrança, estorno, taxas             | Liberação e revogação de acesso a partir dos eventos              |
| Coprodução, afiliados, carteira e saque        | Quem pode se afiliar e onde o link é divulgado                    |
| Pixels Meta e eventos do checkout              | Eventos das páginas do site, consentimento e origem da visita     |

Diretrizes:

1. **Um dono por dado.** Não copie preço, comissão ou funil para editar nos dois lados. Cópia para vitrine é só leitura e atualizada pela resposta da API.
2. **Só o servidor chama a SimIntPay.** O token nunca chega ao navegador ou aplicativo; o front fala com o backend da plataforma, que valida a sessão e o dono do item.
3. **O checkout é o da SimIntPay.** Não recrie formulário de pagamento nem calcule taxa ou juros.
4. **Pagamento confirmado é evento assinado, nunca redirect.** A volta do comprador ao site não prova pagamento.
5. **Valores em centavos inteiros** e percentuais em pontos-base (`1000` = 10%).

## 1. Credencial

O admin cria a plataforma, com dono e tag. O token de integração (`INBOUND_TOKEN`) vai no header `x-access-token`. Guarde-o no cofre de segredos do backend.

Os escopos padrão já incluem catálogo, afiliados, finanças, links, pagamentos, pixels, assinaturas e vouchers, e valem enquanto a plataforma não tiver `INBOUND_OPERATIONS`. Com a lista configurada, ela **substitui** os padrões, então liste todos os que usa:

| Uso                                            | Escopos                            |
| ---------------------------------------------- | ---------------------------------- |
| Cadastrar vendedores                           | `merchants:manage`                 |
| Produtos, ofertas, funil, afiliação e carrinho | `catalog:read`, `catalog:write`    |
| Saldo e saque                                  | `finance:read`, `finance:withdraw` |
| Reler eventos perdidos                         | `events:read`                      |
| Pixels, entregas à Meta e exclusão LGPD        | `pixels:read`                      |
| Nome do afiliado pelo código                   | `affiliates:read`                  |

## 2. Quem recebe

- **Venda própria:** a plataforma vende em nome do dono dela; use os links em [central-sales-api](../central-sales-api.md).
- **Marketplace:** cada vendedor é um comerciante e titular das próprias ofertas. O resto deste guia trata deste caso.

Cadastre o vendedor antes do primeiro produto. A chamada é idempotente:

```http
PUT /platforms/:tag/merchants/:vendedor
{ "cnpj": "CPF ou CNPJ", "legalName": "Nome", "email": "vendedor@exemplo.com" }
```

`:vendedor` é um id estável seu (o EbookSim usa CPF/CNPJ só com dígitos). `adoptByEmail` vincula uma conta existente sem documento; envie apenas com e-mail já verificado.

## 3. Produto e oferta

Rotas sob `/platforms/:tag/merchants/:vendedor`. Titular e plataforma vêm da rota e da credencial; no corpo são recusados.

| Rota                                          | Uso                                               |
| --------------------------------------------- | ------------------------------------------------- |
| `POST products`, `GET`/`PATCH products/:id`   | Item entregável                                   |
| `POST products/:id/files` (multipart `files`) | Qualquer formato, até 100 MB cada, 10 por produto |
| `DELETE products/:id/files/:fileId`           | Remove um arquivo                                 |
| `POST products/:id/image` (multipart `file`)  | PNG, JPG, WEBP ou GIF                             |
| `POST offers`, `GET`/`PATCH offers/:id`       | O que é vendido; a resposta traz `checkoutUrl`    |
| `PUT offers/:id/affiliation`                  | Comissão padrão dos afiliados da oferta           |
| `POST offers/:id/affiliates`                  | Inclui outro vendedor como afiliado da oferta     |
| `GET affiliations`                            | Ofertas que o vendedor divulga e o código em cada |

Modelagem recomendada: **um produto por item entregável e uma oferta por item à venda**. Um combo é uma oferta com vários produtos, não um produto novo.

```json
{
  "name": "Combo Receitas",
  "acceptedMethods": ["PIX", "CREDIT_CARD"],
  "maxInstallments": 6,
  "products": [
    { "productId": "A", "amountCents": 2990, "originalAmountCents": 4990 },
    { "productId": "B", "amountCents": 1990 }
  ],
  "funnel": [
    {
      "role": "BUMP",
      "productId": "C",
      "amountCents": 990,
      "headline": "Leve também"
    },
    {
      "role": "UPSELL",
      "productId": "D",
      "amountCents": 1490,
      "countdownSeconds": 600
    },
    { "role": "DOWNSELL", "productId": "D2", "amountCents": 990 }
  ]
}
```

- O preço da oferta é a soma dos itens; `originalAmountCents` ("de") precisa ser maior que o preço e nunca é cobrado.
- Funil: quantos bumps, upsells e downsells quiser, sem limite por papel (até 50 itens por requisição). Downsell exige upsell e um produto não se repete. `funnel` é a lista completa: enviar `[]` a apaga.
- `countdownSeconds` (30 a 3600) só em upsell/downsell; `headline` até 120 caracteres.
- Há um valor mínimo por oferta, calculado das taxas vigentes. Mostre a mensagem do 400 em vez de fixar o número no seu código.
- Brinde: produto com preço 0 ou item de funil de 0 centavo acompanha itens pagos. Uma oferta só de brindes não passa pelo piso de valor mínimo.
- Arquivos que não cabem no e-mail ou que provedores bloqueiam (ex.: ZIP) seguem como link de download, válido enquanto a venda estiver paga.

## 4. Carrinho (opcional)

Para vender vários itens de uma vez, inclusive de vendedores diferentes, crie um carrinho e use o `checkoutUrl` dele:

```http
POST /platforms/:tag/carts
{ "items": [{ "offerId": "A", "affiliateCode": "k3Jd9s" }, { "offerId": "B" }] }
```

O checkout mostra todos os itens e o conjunto dos order bumps, upsells e downsells deles. O pagamento é um só e cada vendedor, coprodutor e afiliado recebe pela própria oferta. `PUT` troca a lista completa; carrinho pago não muda. Mantenha o carrinho do comprador no seu sistema e crie o da SimIntPay ao finalizar.

## 5. Abrir o checkout

Redirecione para o `checkoutUrl` da oferta ou do carrinho, acrescentando os parâmetros de rastreio abaixo. Nenhum deles muda o preço; `aff` só define quem indicou.

| Parâmetro                               | Envie                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| `aff`                                   | código do afiliado. No carrinho, a comissão usa o `affiliateCode` de cada item |
| `vid`                                   | id estável do visitante no seu site; vira o `external_id` da Meta              |
| `src`, `utm_*`, `fbclid`, `fbc`, `fbp`  | origem da visita; volta em `tracking` nos eventos de venda                     |
| `consent=granted` ou `consent=rejected` | escolha do visitante no seu aviso; omita só se ele ainda não escolheu          |
| `cid`                                   | id do item no seu site, o mesmo `content_ids` dos seus eventos                 |
| `ic=1`                                  | seu site já enviou `InitiateCheckout` à Meta nesta visita                      |
| `renewal=1`                             | comprador já é cliente: nenhum evento sai                                      |
| `test=1`                                | navegador de teste: nada vai à Meta                                            |

- Monte com `URL`/`searchParams.set`, nunca concatenando texto: o `checkoutUrl` já tem query.
- `vid` e `src` são diferentes. Nome de anúncio em `vid` faria todos os visitantes dele parecerem a mesma pessoa.
- Com `consent=rejected`, não envie `vid`, `utm_*`, `fbclid`, `fbc` nem `fbp`. `aff` continua, porque paga a comissão.
- Cada valor tem até 500 caracteres; fora do formato é descartado sem erro.

## 6. Afiliados

- O afiliado é **da oferta**: `POST offers/:id/affiliates` com `{ "merchantId": "..." }` inclui um vendedor na oferta de outro e devolve o código dele. Repetir devolve o mesmo código.
- O percentual é padrão da oferta, não de cada pessoa: `PUT offers/:id/affiliation` com `{ "percentageBps": 3000 }`. `null` fecha a oferta aos afiliados.
- Cada oferta tem um código próprio para a mesma pessoa. `GET affiliations` lista os códigos atuais do vendedor; monte o link na hora, sem guardar cópia.
- No carrinho, o `affiliateCode` é reconhecido mesmo se o link perdeu maiúsculas ou minúsculas no caminho.
- Os eventos de venda trazem quem ganhou a comissão; `merchantId` é o id que a sua plataforma deu a essa pessoa.
- A comissão incide sobre o líquido após taxas e sai da parte do vendedor. Deixe essa base clara na sua tela.
- O próprio vendedor e o comprador que usa o próprio código não geram comissão.
- Coprodutores e participações na margem são configurados no painel. Regras completas em [afiliados](../afiliados.md).
- Guarde o código com maiúsculas e minúsculas como chegou. No `aff` da URL a comparação é exata.
- O mesmo afiliado tem um código por oferta e outro da plataforma: não use o código como identidade da pessoa em relatórios.
- O afiliado do evento de venda (`affiliate` ou `affiliates[]`) é a fonte da verdade. `tracking.aff` mostra o link usado e não prova comissão.

## 7. Rastreio

O checkout já envia os próprios eventos à Meta, pelo navegador e pelo servidor, para os pixels cadastrados aqui. Não crie outro envio de `Purchase` na plataforma.

| Etapa                                                                                                                              | Quem envia                                    |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Páginas do site (`PageView`, `ViewContent`, cadastro)                                                                              | Plataforma                                    |
| `InitiateCheckout`                                                                                                                 | Um dos dois: o checkout, ou o site com `ic=1` |
| `AddToCart` de order bump, `AddPaymentInfo`, `PixGerado`, `PixCopiado`, `BoletoGerado`, `CartaoRecusado`, `Purchase`, `StartTrial` | SimIntPay                                     |
| GA4 e outros destinos                                                                                                              | Plataforma, a partir dos eventos de venda     |

- **Cadastro do pixel:** ID e token da CAPI ficam na SimIntPay, por plataforma, oferta, coprodutor ou afiliado. Não guarde o token também na plataforma.
- **Precedência:** afiliado > oferta > plataforma; o coprodutor acompanha o dono, nunca o afiliado. Para disparar os eventos do site nos mesmos pixels, leia `GET /platforms/:tag/pixels?aff=&offer=` no servidor: a resposta já vem só com quem deve receber. O `capiToken` não pode ir ao navegador, a log ou a banco.
- **Consentimento:** a mesma resposta traz `consentMode`. `unless-rejected` (padrão) envia quando não há resposta; `granted-only` exige aceite. Site que promete rastrear só com permissão precisa de `granted-only`.
- **Sem repetir:** `purchase_approved`, `pix_generated` e `card_declined` trazem `metaDelivery` com o que a Meta já aceitou. Se a plataforma também envia, pule esses pixels e use o mesmo `event_id` (`purchase_<orderId>`).
- **Conferência:** `GET /platforms/:tag/pixel-events?orderId=A&orderId=B` mostra o resultado de cada envio (até 100 vendas).
- **LGPD:** ao excluir um titular, chame `POST /platforms/:tag/checkout-tracking/erase` com `{ "email", "phone" }`.
- **Falha de rastreio nunca bloqueia a compra:** sem resposta em pouco tempo, siga para o checkout.

**Limite atual:** a compra de **carrinho** não gera evento de Meta, da abertura ao pagamento. A origem ainda volta em `tracking`. Para um item só, prefira o `checkoutUrl` da oferta com `aff`.

Lista completa, dados enviados e reenvio: [eventos do checkout](../eventos-checkout.md). Cadastro: [pixels](../pixels.md). Referência em produção: `docs/development/simintpay.md` no repositório do Rastrewin.

## 8. Eventos de venda

Configure `WEBHOOK_URL` (HTTPS) e `WEBHOOK_SECRET` na plataforma. Para cada entrega:

1. Calcule o HMAC-SHA256 hexadecimal do **corpo bruto** e compare, em tempo constante, com `x-simintpay-signature`.
2. Ignore `eventId` já processado; grave-o na mesma transação da liberação de acesso.
3. Responda 2xx só depois de gravar. Outro status ou demora acima de 10 s gera nova tentativa.
4. Responda 2xx também a evento assinado que você não usa, e registre o nome. Não há limite de tentativas: um 400 faz o mesmo aviso voltar até uma vez por hora, sem fim.

| Evento                                           | Ação                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| `purchase_approved`                              | Libera **cada** `items[].productId` ao `customerEmail`                     |
| `purchase_refunded`, `chargeback`                | Revoga o acesso daquela venda                                              |
| `purchase_partially_refunded`                    | Registra; não revoga sozinho                                               |
| `refund_requested`                               | Venda em disputa; decida se suspende                                       |
| `pix_generated`, `pix_expired`, `card_declined`  | Recuperação de venda; nunca libera                                         |
| `subscription_activated`, `subscription_renewed` | Acompanham o `purchase_approved` do mesmo pagamento; não libere duas vezes |
| `subscription_expired`                           | Encerra o acesso da assinatura; `orderId` é o contrato                     |

Libere pelos `productId`, não pela oferta: bumps entram na mesma venda e upsell/downsell chegam como outra venda. No carrinho, `cartId` substitui `offerId`. `orderId` identifica a venda e liga o estorno à liberação. Os eventos são montados a cada 30 segundos; para recuperar falhas, leia `GET /platforms/:tag/event-history?cursor=`.

## 9. Repetição e erros

- `POST products` e `POST offers` exigem `idempotency-key` (até 128 caracteres). Use uma chave derivada do seu item, como `livro-42`, e não um valor aleatório por tentativa. Repetir devolve o registro existente **sem** aplicar o corpo novo; para alterar, use `PATCH`.
- 400: dado inválido, mostre a mensagem. 401/403: token ou escopo. 404: vendedor não cadastrado ou item de outro vendedor. 409: conflito, releia antes de repetir. 5xx ou timeout: repita com a mesma chave.
- Grave os ids retornados junto do seu item antes de seguir para o próximo passo.

## 10. Migrar um sistema que já vende

1. Cadastre os vendedores e crie produtos e ofertas, sem mudar o checkout.
2. Confira preço, arquivos e percentual item a item.
3. Ligue o recebimento de eventos e valide com uma compra real de valor baixo.
4. Vire o botão de compra por item ou por vendedor, com volta possível.
5. Mantenha o fluxo antigo até as vendas pendentes, garantias e estornos terminarem. Uma venda pertence a um só fluxo: nunca lance comissão nos dois.

## Antes de ir ao ar

- [ ] Token só no servidor; escopos padrão ou lista explícita conferida
- [ ] Vendedor A não lê nem altera item do vendedor B
- [ ] Assinatura inválida é recusada e evento repetido não duplica acesso
- [ ] Bump, upsell e downsell liberam os produtos certos
- [ ] Carrinho com dois vendedores paga cada um pela própria parte
- [ ] Estorno revoga o acesso
- [ ] Venda com e sem `aff` confere com a carteira do vendedor e a do afiliado
- [ ] Arquivo grande e arquivo bloqueado por e-mail chegam como link
- [ ] Compra com `utm_*` no link devolve a mesma origem em `tracking`
- [ ] Recusa no aviso de privacidade chega como `consent=rejected` e nenhum evento sai
- [ ] Com `test=1`, o painel registra o evento e a Meta não recebe; depois, um `Purchase` real aparece uma vez só
- [ ] Evento assinado desconhecido recebe 2xx
