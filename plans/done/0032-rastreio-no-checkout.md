# 0032 — Rastreio no checkout (Pixel + CAPI por plataforma, oferta e afiliado)

## Objetivo

O checkout da SimIntPay (`checkout/`, rota `?oferta=`) passa a disparar eventos Meta (Pixel no navegador + API de
Conversões no servidor, mesmo `event_id`) usando os pixels que a SimIntPay já guarda (`PixelConfig`, `docs/pixels.md`).
Hoje o checkout só repassa `utm_*`, `src`, `fbclid`, `fbc`, `fbp` e `aff` para a cobrança (`payment-tracking.ts`) e não
dispara nada: o integrador (Rastrewin) só enxerga o checkout pelos webhooks de venda.

## Decisões

- **Qual pixel recebe:** o nível mais específico que existir vence e os menos específicos não recebem:
  afiliado > oferta > plataforma. Coprodutor recebe junto do nível "dono" que vencer (oferta ou plataforma), nunca
  quando há pixel de afiliado. É a mesma regra que o Rastrewin aplica hoje (`selectPixels`,
  `track/src/lib/simintpay/pixels.ts`); passa a morar na SimIntPay (`modules/pixel/select-pixels.ts`, função pura com
  teste) e o `GET /platforms/:tag/pixels` ganha `?resolve=1`, que já devolve só o conjunto vencedor. Sem `resolve`, o
  contrato atual continua igual (compatibilidade enquanto o Rastrewin migra).
- **Afiliado do evento:** no navegador, o `aff` da URL do checkout; nos eventos de pagamento, o afiliado gravado na
  venda (o que a SimIntPay já usa para a comissão). Oferta: a da própria página/cobrança.
- **Sem falha silenciosa para o dono:** a resolução é local (mesmo banco), não há "consulta que falha". Se a leitura do
  pixel der erro, o evento não sai para nenhum pixel e entra na fila de reenvio.
- **Servidor primeiro:** o CAPI sai do backend da SimIntPay com o token decifrado em memória (nunca vai ao navegador,
  nunca em log). O Pixel do navegador é a segunda via; bloqueador de anúncio não perde o evento.
- **Chave por plataforma:** `Platform.checkoutTracking` (novo): `enabled` (padrão **desligado**), `events` (lista dos
  eventos ligados) e `consentMode` (`granted-only`, padrão, ou `unless-rejected`). Nenhuma plataforma existente muda
  de comportamento ao publicar.
- **Consentimento (LGPD):** o checkout fica em outro domínio e não lê o cookie do site do integrador. O integrador
  informa a escolha no link: `consent=granted|rejected`. `granted-only` só dispara com `granted`;
  `unless-rejected` dispara salvo `rejected` (modo "sem aviso, legítimo interesse" do Rastrewin). `rejected` nunca
  dispara, em nenhum modo. Revisão jurídica do texto de privacidade pendente antes de ligar em produção.
- **Modo teste:** `test=1` no link: nada vai à Meta (o evento é só registrado como "teste").
- **Mesmos `event_id` do Rastrewin** para os eventos de pagamento (`purchase_<tx>`, `addpaymentinfo_<tx>`,
  `pixgerado_<tx>`, `cartaorecusado_<tx>`, `<tx>` = id da transação). Se os dois lados enviarem ao mesmo pixel durante a
  troca, a Meta conta uma vez só. Eventos do navegador usam um UUID gerado na hora e mandado junto da chamada à API.
- **Renovação não é compra nova:** o ciclo pago de uma assinatura que já tinha ciclo pago não dispara `Purchase` nem
  `AddPaymentInfo` (igual ao que o Rastrewin faz hoje). A tela `?renovar` e a cobrança automática de cartão não
  disparam nada.
- **Nunca enviado:** número, validade e CVV do cartão, CPF/CNPJ em claro, texto digitado, troca de forma de pagamento,
  cupom, erros de validação. Contato do comprador só com hash (SHA-256 normalizado), como a Meta exige.

## Eventos do checkout (ação → evento)

Canal: **N** = Pixel no navegador, **S** = CAPI pelo servidor. "S (webhook)" = o servidor dispara quando a transação
muda de estado, sem depender do navegador. Eventos de página levam `event_source_url` da página do checkout.

| #   | Ação do comprador                                                                                                           | Evento                        | Canal           | `event_id`            | Dados principais                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | --------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Abre o checkout e a oferta/pixel carregam                                                                                   | `PageView`                    | N + S           | UUID da página        | URL, `fbp`/`fbc`, IP/UA (S)                                                                             |
| 2   | Idem (só se a plataforma ligar; o Rastrewin deixa **desligado** no início)                                                  | `InitiateCheckout`            | N + S           | UUID da página        | `content_ids`, `value`, `currency` BRL, `num_items`                                                     |
| 3   | Marca um order bump                                                                                                         | `AddToCart`                   | N + S           | UUID do clique        | `content_ids` = código do bump, `value` do bump. Desmarcar não envia nada                               |
| 4   | Clica em "Copiar código PIX"                                                                                                | `PixCopiado`                  | N + S           | UUID do clique        | `value`, `order_id`. Evento personalizado, **desligado por padrão**                                     |
| 5   | Confirma o pagamento e a cobrança é aceita: PIX gerado, cartão enviado (aprovado, recusado ou em análise) ou boleto emitido | `AddPaymentInfo`              | N + S           | `addpaymentinfo_<tx>` | `value`, `contents`, `content_ids`, `order_id`; uma vez por transação (nova tentativa = nova `<tx>`)    |
| 6   | O PIX é gerado (resposta da cobrança/assinatura)                                                                            | `PixGerado`                   | N + S           | `pixgerado_<tx>`      | mesmos dados do 5                                                                                       |
| 7   | O cartão é recusado                                                                                                         | `CartaoRecusado`              | N + S           | `cartaorecusado_<tx>` | mesmos dados do 5                                                                                       |
| 8   | O boleto é emitido                                                                                                          | `BoletoGerado`                | N + S           | `boletogerado_<tx>`   | mesmos dados do 5. Evento novo (o Rastrewin não vende por boleto)                                       |
| 9   | O pagamento é confirmado: cartão aprovado na resposta, PIX confirmado pelo SSE/polling, boleto compensado                   | `Purchase`                    | N + S (webhook) | `purchase_<tx>`       | `value` = total cobrado (com juros do parcelamento), `currency`, `contents`, `order_id`; só compra nova |
| 10  | Aceita um upsell/downsell (cobrança de um clique)                                                                           | `AddPaymentInfo` e `Purchase` | N + S           | ids da nova `<tx>`    | como 5 e 9, com `content_category` = `upsell`/`downsell`                                                |
| 11  | Recusa o upsell/downsell, reembolso, chargeback, PIX expirado, voucher, erro                                                | — nada —                      | —               | —                     | A Meta não recebe (igual ao Rastrewin hoje; o reembolso já vai ao GA4 pelo integrador)                  |

Regras comuns: o `Purchase` do servidor sai da transição da transação para `COMPLETED` (cobre quem fechou a aba antes
de a tela atualizar); o do navegador só cobre quem está na tela e usa o mesmo `event_id`. `content_ids`: o valor de
`cid` do link quando existir (o integrador manda o id do plano), senão o código da oferta (e dos bumps). Matching de
usuário (S): `em`, `ph`, `fn`, `ln` (hash), `external_id` = `src` do link (mesmo id do visitante do Rastrewin, então a
Meta junta o que veio do site com o do checkout), `fbc`/`fbp`, `client_ip_address` e `client_user_agent` guardados na
cobrança.

## Backend (`backend/src/modules/pixel` + `offer`)

- Migration aditiva: `Platform.checkoutTracking Json?`; na cobrança, `clientIp`, `clientUserAgent`, `trackingConsent`,
  `trackingTest` (colunas próprias, não dentro de `tracking`); tabela `PixelEventOutbox` (`eventId`, `scopeKey` do pixel,
  nome, corpo sem token, tentativas, `nextAttemptAt`, `deliveredAt`, resposta resumida da Meta), única por
  (`eventId`, `pixelId`).
- `payment-tracking.ts` (backend e `checkout/src/lib`): acrescentar `cid`, `consent` (`granted|rejected`) e `test` (`1`)
  à lista permitida, mantendo limite de 500 caracteres e descarte silencioso de valor inválido.
- `GET /ofertas/public/:code/rastreio?aff=`: devolve só `{ pixels: [{ pixelId }], events, consentMode }` do conjunto
  vencedor, `no-store`, sem token. Caminho neutro de propósito (bloqueadores barram "pixel"/"track"). Plataforma com o
  rastreio desligado devolve lista vazia.
- `POST /ofertas/public/:code/rastreio/eventos`: eventos de navegador (1 a 4). Corpo: nome, `eventId`, URL, dados
  permitidos. Valida o nome contra a lista da plataforma, aplica consentimento/teste, enfileira. IP e UA vêm da
  requisição. Limite de taxa próprio.
- `CheckoutTrackingService` (novo): resolve os pixels (`select-pixels`), monta o evento (hash dos dados do comprador,
  `buildUserData` equivalente ao `track/src/lib/meta/capi.ts`) e grava no outbox. Um worker envia ao Graph API com
  o token decifrado (`decryptPlatformSecret`), com a mesma agenda de reenvio do Rastrewin para vendas
  (+5 min, +15 min, +30 min, +1 h, +2 h, +4 h, +8 h, +12 h, depois a cada 12 h até 6,5 dias; a Meta recusa evento com
  mais de 7 dias). Falha de rede repete uma vez em 1,5 s com o mesmo `event_id`. Um pixel com falha não afeta os outros.
- Eventos 5 a 9 do servidor: chamar o serviço nos pontos onde a transação muda de estado (`PIX_GENERATED`, `FAILED`
  de cartão, `COMPLETED`; os mesmos estados que `PlatformSalesEventsService.capture` já lê, mas **sem depender** de a
  plataforma ter webhook de vendas). Idempotente por `eventId`. Respeitar `renewal` (ciclo pago anterior).
- Retenção: IP/UA da cobrança e o corpo dos eventos entram na limpeza que já existe (90 dias para IP/UA; corpo do
  outbox some em 14 dias; a linha fica para auditoria sem dados pessoais).
- Auditoria: `PixelConfigRevision` já cobre o pixel; o painel ganha o estado de entrega por evento (entregue, tentando,
  recusado pela Meta, teste, sem consentimento).

## Checkout (`checkout/`)

- `useCheckoutTracking(code)` (novo hook): busca `/rastreio`, carrega `fbevents.js` só se houver pixel e o consentimento
  permitir, `fbq('init')` para cada pixel devolvido e `fbq('trackSingle', pixelId, ...)` com o `eventId`, e chama
  `/rastreio/eventos` para o par CAPI. Falha de rede ou bloqueio do script nunca atrapalha o pagamento.
- Ligar o hook em `OfferCheckout` (página pronta, bump, resposta da cobrança/assinatura, confirmação do PIX) e em
  `PixPayment` (copiar código). `OfferRenewal`, `OfferFunnelScreen` só ganham o evento do item 10. A página de
  prévia do painel (`previewOffer`) nunca dispara.
- `CreditCardForm` (pagamento direto dos sistemas vizinhos, sem oferta) fica fora do escopo.
- Content-Security-Policy do checkout: liberar `connect.facebook.net` (script) e `www.facebook.com` (imagem do pixel).

## Painel da SimIntPay (`frontend/`)

- Em "Plataformas", seção "Rastreio do checkout": liga/desliga, lista de eventos, modo de consentimento, entrega
  recente por evento. Texto do modo `unless-rejected` explica que o integrador responde pelo aviso ao visitante.
- Em `PixelDialog`, avisar que o pixel agora também recebe os eventos do checkout (afiliado e oferta substituem os
  níveis acima, como já no Rastrewin).

## O que muda no Rastrewin (relatado aqui; plano próprio em `rastrewin/plans` quando este começar)

Pré-requisito: o pixel do painel do Rastrewin (hoje só no `track`, com o token em Configurações › Pixels Meta) precisa
existir também como pixel de **plataforma** na SimIntPay; senão o checkout não envia ao pixel principal.

Adaptar:

1. **Link do checkout** (`frontend/lib/track.ts` `withTracking`, backend `checkoutUrlWithPrefill`, `tracking.ts`
   `TRACKING_KEYS`): acrescentar `consent` (lido do `_trck_consent`; no modo sem aviso, `rejected` só se recusou),
   `test` (`_trck_teste`) e `cid` (id do plano: `basico`, `pro`, `vip`), para manter o mesmo `content_ids` do funil.
2. **Config da plataforma na SimIntPay** do Rastrewin: `consentMode = unless-rejected` (modo atual em produção),
   eventos ligados só os de pagamento (5 a 9); `InitiateCheckout` fica **desligado**, porque o do Rastrewin
   (`InitiateCheckout` no clique, que alimenta o Funil do painel) tem outro `event_id` e a Meta contaria duas vezes.
   Decidir depois se o evento da SimIntPay (que sabe que a página abriu de verdade) passa a ser o único; hoje o doc
   admite que "checkout aberto" só significa "navegação disparada".
3. **`track`: parar de enviar à Meta** `AddPaymentInfo`, `PixGerado`, `CartaoRecusado` e `Purchase`, mantendo o registro
   local (visitante, `events_log`, `purchases`, funil, jornada, receita) e o GA4 (`purchase`, `add_payment_info`,
   `refund`), que a SimIntPay não envia. Controle por uma chave por evento, para virar de um em um e voltar atrás sem
   deploy; com a mesma `event_id` e o mesmo pixel, a sobreposição na virada não duplica.
4. **Remover** quando a virada estiver estável: o ramo da Meta em `sales/deliver.ts`/`add-payment-info.ts`, a agenda de
   reenvio para o destino Meta (`retry-schedule.ts`), o "Reenviar agora" da Meta, o truque de `AddPaymentInfo` 1 s
   antes do `Purchase`, e a lógica "consulta à SimIntPay falhou, não envia nada" para vendas (a SimIntPay resolve
   localmente). `selectPixels` fica só para eventos de funil (landing/VSL) e `/api/config/public`, trocado por
   `?resolve=1` para a regra ter uma só implementação.
5. **Perda de visibilidade:** a aba Faturamento e os alertas "Meta recusou" deixam de saber o que a Meta respondeu às
   vendas. Mitigação: endpoint de leitura na SimIntPay (`GET /platforms/:tag/pixel-events?orderId=`) e o Rastrewin
   mostra o estado; até lá a coluna "Envio" passa a dizer "enviado pela SimIntPay".
6. **Privacidade:** a política (`frontend/app/privacidade`) e `docs/business-rules.md` passam a dizer que o checkout
   da SimIntPay também envia hash de contato à Meta; o texto vai ao advogado antes de ligar. Pedidos de exclusão
   (LGPD) no Rastrewin precisam avisar a SimIntPay para apagar IP/UA e eventos pendentes (a Meta continua sem apagar).
7. **Docs:** `docs/development/simintpay.md` (seção "Affiliate pixels") e as regras de pixel em `business-rules.md`.

Não precisa mudar: captura do visitante (`t.js`), eventos de landing e VSL, `CompleteRegistration`, `InitiateCheckout`
(enquanto a chave estiver desligada), painel de analytics, GA4, modo teste e consentimento do site.

## Situação

Código da SimIntPay completo em 25/12/2026. Pendente, fora deste repositório ou dependente de pessoas: teste real na
Meta, texto de privacidade (advogado), plano e virada do Rastrewin.

Diferenças em relação ao desenho original:

- O contexto da cobrança (IP, navegador, consentimento, teste, `cid`) ficou na tabela `CheckoutTrackingContext`, não em
  colunas da `Charge`: é gravado só com o rastreio ligado, é apagado em 90 dias e deixa a renovação de fora por
  construção. `cid`, `consent` e `test` não entram em `Transaction.tracking` (nem nos webhooks do integrador).
- O navegador não manda URL, preço nem itens no evento: o servidor os deriva. A URL da página perde os dados do comprador
  antes de o script da Meta carregar.
- `Purchase` e os demais eventos de pagamento são lidos pela fila a cada 10 s, em vez de chamados nos fluxos financeiros.
- O checkout não tem Content-Security-Policy de script na rota de venda, então não houve o que liberar.
- Não existia limpeza de 90 dias para reaproveitar; o worker da fila tem a sua, diária.
- A leitura `GET /platforms/:tag/pixel-events` (item 5 do Rastrewin) fica para quando a virada começar.

Mudanças de 26/12/2026, a pedido do dono do produto: sem chave de liga/desliga (sempre ligado onde houver pixel, inclusive
em oferta avulsa); todos os eventos e `unless-rejected` como padrão; `ic=1` e `renewal=1` no link; `metaDelivery` no webhook,
que substitui a virada manual evento a evento no Rastrewin. Estado atual em [eventos do checkout](../../docs/eventos-checkout.md).

## Passos

- [x] `select-pixels.ts` na SimIntPay (porta de `selectPixels` + testes de precedência) e `?resolve=1` no endpoint.
- [x] Migration + `Platform.checkoutTracking` + colunas da cobrança + `PixelEventOutbox`; allowlist `cid`/`consent`/`test`.
- [x] `CheckoutTrackingService` + worker de envio + reenvio + retenção.
- [x] Endpoints públicos `/rastreio` e `/rastreio/eventos` (com taxa e validação) + eventos de servidor 5 a 9.
- [x] Hook e disparos no `checkout/` (eventos 1 a 4 e pagamento), CSP, prévia sem disparo.
- [x] Painel: configuração por plataforma e estado de entrega.
- [x] Testes de integração: precedência, consentimento, teste, renovação, deduplicação por `event_id`, token fora de log.
- [ ] Teste real na Meta com "Test Events" no pixel da plataforma, sem afiliado e com afiliado, antes de ligar.
- [x] `docs/pixels.md` e `docs/business-rules.md` atualizados (deixa de ser "só guarda e serve").
- [x] Adaptação do Rastrewin (link do checkout e envio à Meta sem repetição, por `metaDelivery`).

## Em aberto (decidir antes de ligar)

- Interpretei "plataforma → oferta → afiliado" como ordem de especificidade (o mais específico vence). Se a intenção for
  somar os três, muda só `select-pixels` e a regra no Rastrewin.
- Coprodutor: mantido como no `docs/pixels.md` (acompanha o dono, não o afiliado).
- Texto de privacidade e base legal do envio pelo checkout (advogado).
- `PixCopiado` e `BoletoGerado`: valem o ruído? Padrão proposto: `PixCopiado` desligado, `BoletoGerado` ligado só onde
  houver boleto.
- Se o `InitiateCheckout` do checkout substitui o do Rastrewin (mais exato, mas exige o `track` registrar o evento
  localmente para o Funil continuar contando).
