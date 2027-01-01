# Eventos rastreados no checkout

O que o checkout da SimIntPay registra e envia à Meta, em qual ação e para quem. Regras de cadastro e precedência dos
pixels: [pixels](pixels.md). Código: `backend/src/modules/pixel/` e `checkout/src/hooks/use-checkout-tracking.ts`.

## Quando está ligado

Sempre. Não há chave de liga/desliga: se a plataforma, a oferta ou o afiliado da visita tem pixel cadastrado, os eventos
saem. Sem nenhum pixel que se aplique, o checkout não carrega o script da Meta e nada é gravado. Vale também para oferta
avulsa (sem plataforma), com o pixel da própria oferta.

O cadastro do pixel pede o ID e o token da API de Conversões (CAPI), então todo pixel cadastrado recebe pelos dois
caminhos: navegador (Pixel) e servidor (CAPI).

## Quem recebe

| Situação da visita ou venda             | Recebe                                       |
| --------------------------------------- | -------------------------------------------- |
| Afiliado com pixel                      | só o afiliado                                |
| Sem pixel de afiliado, oferta com pixel | a oferta e os coprodutores que têm pixel     |
| Só a plataforma tem pixel               | a plataforma e os coprodutores que têm pixel |

O coprodutor é parceiro direto do dono e acompanha o nível dele. Na página, o afiliado é o `aff` do link; no pagamento, é
o afiliado gravado na venda (o mesmo da comissão).

## Ações e eventos

| Ação do comprador                       | Evento             | Tipo          | Caminho              | `event_id`              |
| --------------------------------------- | ------------------ | ------------- | -------------------- | ----------------------- |
| Abre o checkout e a oferta carrega      | `PageView`         | padrão        | navegador + servidor | UUID da página          |
| Idem                                    | `InitiateCheckout` | padrão        | navegador + servidor | UUID da página          |
| Marca um order bump                     | `AddToCart`        | padrão        | navegador + servidor | UUID do clique          |
| Copia o código PIX                      | `PixCopiado`       | personalizado | navegador + servidor | UUID do clique          |
| Envia o pagamento e a cobrança é aceita | `AddPaymentInfo`   | padrão        | navegador + servidor | `addpaymentinfo_<tx>`   |
| O PIX é gerado                          | `PixGerado`        | personalizado | navegador + servidor | `pixgerado_<tx>`        |
| O boleto é emitido                      | `BoletoGerado`     | personalizado | navegador + servidor | `boletogerado_<tx>`     |
| O cartão é recusado                     | `CartaoRecusado`   | personalizado | navegador + servidor | `cartaorecusado_<tx>`   |
| O pagamento é confirmado                | `Purchase`         | padrão        | navegador + servidor | `purchase_<tx>`         |
| Começa um teste grátis                  | `StartTrial`       | padrão        | navegador + servidor | `starttrial_<contrato>` |
| Aceita upsell ou downsell               | os de pagamento    | —             | navegador + servidor | ids da nova `<tx>`      |

- `<tx>` é o id da transação. Os dois caminhos usam o mesmo `event_id`, e a Meta conta uma vez.
- O `value` da compra é o preço base: **sem os juros do parcelamento** e já com o cupom aplicado. Em `content_ids`/`contents` vão os itens com preço individual (`item_price`) ajustado para a soma bater com `value`.
- O `event_id` do `StartTrial` deriva do contrato (`starttrial_<contrato>`), então repetir o início do teste não duplica o evento na Meta. Envia `value: 0` e `currency: BRL`.
- Os eventos de pagamento saem do servidor pela mudança de estado da transação. O `Purchase` sai mesmo que o comprador
  feche a aba antes de o PIX cair.
- No upsell e no downsell, os eventos levam `content_category` = `upsell` ou `downsell`.
- Na assinatura com cartão recusado, o `CartaoRecusado` sai só pelo servidor: a resposta não traz o id da transação.

### O que não gera evento

**Compra de carrinho** (`?carrinho=`), da abertura ao pagamento: as rotas de rastreio e o contexto da cobrança só conhecem oferta.

Desmarcar order bump, aplicar cupom, trocar a forma de pagamento, erro de validação, recusar upsell, PIX expirado,
reembolso, chargeback, renovação (cobrança automática e link `?renovar`), pagamento direto sem
oferta (`?value=`) e a prévia do painel.

## Dados enviados

| Grupo     | Campos                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------- |
| Venda     | `value`, `currency` (BRL), `content_ids`, `contents`, `num_items`, `order_id`, `payment_method`       |
| Comprador | e-mail, telefone, primeiro nome e último sobrenome, só com hash SHA-256, nos eventos de pagamento     |
| Visita    | `external_id` (hash do `vid` do link), `fbp`, `fbc`, IP, navegador e o endereço da página do checkout |

`content_ids` é o `cid` do link quando existe, senão o código da oferta; os bumps usam o id do produto. O `value` da
compra é o preço base, sem os juros do parcelamento.

Nunca vão: CPF/CNPJ, número, validade ou CVV do cartão, e texto digitado. Antes de carregar o script da Meta, o checkout
tira nome, e-mail, documento e telefone do endereço da página, e os eventos automáticos da Meta ficam desligados.

## Parâmetros do link

| Parâmetro                               | Efeito                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------- |
| `aff`                                   | afiliado da visita: comissão e pixel                                                         |
| `vid`                                   | id do visitante: usado como `external_id` nos eventos (Meta). Sem ele, não há `external_id`. |
| `src`, `utm_*`, `fbclid`, `fbc`, `fbp`  | atribuição; gravada na transação e devolvida no webhook de venda                             |
| `cid`                                   | id do item principal em `content_ids`                                                        |
| `consent=granted` ou `consent=rejected` | escolha do visitante no site do integrador; `rejected` nunca envia                           |
| `test=1`                                | nada vai à Meta; o servidor só registra que o evento aconteceu                               |
| `ic=1`                                  | o site já enviou o `InitiateCheckout` desta visita; não sai de novo                          |
| `renewal=1`                             | o comprador já é cliente do integrador; nenhum evento sai                                    |

## Consentimento

Sem resposta no link, o padrão é **enviar** (`unless-rejected`), e o dono da plataforma responde pelo aviso de privacidade.
Quem precisa de aceite prévio escolhe "Só com consentimento" (`granted-only`) em Plataformas › Pixel, e então só
`consent=granted` envia. Ali também se escolhe quais eventos saem. Oferta avulsa usa os padrões.

## Fila e reenvio

Cada evento vira uma linha por pixel em `PixelEventOutbox`. O envio roda a cada 10 s. Em falha, tenta de novo em +5, +15 e
+30 min, +1, +2, +4, +8 e +12 h e depois a cada 12 h até 6,5 dias, porque a Meta recusa evento com mais de 7. O estado
aparece em "Entregas recentes" no diálogo do pixel da plataforma e da oferta.

## O que fica registrado aqui

| Registro                  | Conteúdo                                                          | Prazo                                 |
| ------------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| `PixelEventOutbox`        | evento, pixel, nível, estado, tentativas, hora e transação        | a linha fica; o corpo some em 14 dias |
| `CheckoutTrackingContext` | IP, navegador, consentimento, teste e `cid` de cada cobrança nova | 90 dias                               |
| `Transaction.tracking`    | atribuição (`utm_*`, `src`, `aff`...)                             | o da transação                        |

É um registro **de entrega**, não de comportamento. Diferente do `track` do Rastrewin, não há cadastro de visitante,
jornada, funil nem relatório por página, e um evento sem pixel que se aplique não é gravado.

## Integrador que também envia à Meta

O webhook de venda (`purchase_approved`, `pix_generated`, `card_declined`) informa o que o checkout já enviou:

```json
{
  "metaDelivery": [
    {
      "event": "Purchase",
      "level": "platform",
      "pixelIds": ["123456789012345"]
    }
  ]
}
```

- `level` é o nível que venceu: `affiliate`, `offer` ou `platform`.
- Só entra o que a Meta já aceitou. Evento ainda na fila, com falha, cancelado, em teste, sem consentimento, desligado na
  plataforma ou sem pixel não aparece na lista.
- O campo falta se a leitura da fila falhar. Nesse caso os dois lados podem enviar, e a Meta deduplica pelo `event_id`.

O Rastrewin usa este campo para não repetir os eventos de pagamento. Ele continua com o registro local, o GA4 e os eventos
do site, e só envia à Meta o pixel do painel dele que não está cadastrado aqui.
