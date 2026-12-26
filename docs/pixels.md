# Pixels Meta por plataforma, oferta, coprodutor e afiliado

A SimIntPay guarda pixels Meta (ID do pixel + token da API de Conversões, CAPI), **dispara os eventos do
próprio checkout** quando a plataforma liga o rastreio ([abaixo](#rastreio-do-checkout)) e serve os pixels ao
integrador, hoje o Rastrewin, que dispara os eventos do site dele. Código: `backend/src/modules/pixel/`.

## Modelo

- `PixelConfig` (chave `scopeKey` única), com `level` (`platform` | `offer` | `coproducer` | `affiliate`):
  - `platform:<platformId>` e `offer:<offerId>`: pixel do nível (a oferta pode ser **avulsa**, sem plataforma
    ativa: `platformId` é nulo só nesse caso);
  - `coproducer:<platformId>:<userId>` e `affiliate:<platformId>:<userId>`: pixel pessoal por plataforma;
  - `coproducer-offer:<offerId>:<userId>` e `affiliate-offer:<offerId>:<userId>`: pixel pessoal da pessoa
    em uma oferta (`offerId` preenchido junto de `userId`).
    Campos: `pixelId` (`^[0-9]{5,25}$`), `tokenCipher`, `tokenHint` (`••••abcd`), `version`, `actorId`.
    `isActive` segue na tabela por compatibilidade, mas **pixel salvo é sempre ativo**: não há desativar, só
    remover. Migrations aditivas `20261221150000_pixel_configs` e `20261222120000_pixel_coproducer_and_removal`.
- O token é cifrado com o mesmo mecanismo dos segredos de plataforma (`encryptPlatformSecret`, AES-256-GCM,
  chave `PLATFORM_CONFIG_ENCRYPTION_KEY`). **Nunca volta em leitura de tela**: só `tokenHint` e
  `configured`. Só o endpoint servidor a servidor abaixo o devolve decifrado.
- `PixelConfigRevision`: auditoria imutável de cada versão aceita (quem alterou, `tokenChanged`, `removed`,
  sem token). Remover apaga o pixel e o token e grava uma revisão `removed`; recriar continua a numeração.

## Regras de edição

Criação exige o token; na edição, token em branco mantém o salvo. Versão otimista (`version` do corpo ou da
query do DELETE = versão salva, senão 409). Permissões (sessão; o token de integração **não configura**):

- **Plataforma**: admin ativo e dono aprovado da plataforma.
- **Oferta**: admin ativo, dono aprovado da oferta e dono aprovado da **plataforma da oferta** (qualquer oferta
  dela, mesmo de outro dono). Oferta avulsa: só o dono dela e admin.
- **Afiliado** e **coprodutor**: cada um edita o seu pelo caminho "meus", nunca o do dono nem o de outra
  pessoa. Admin e donos (abaixo) também configuram o pixel pessoal de quem consta na lista do nível, pelo
  caminho "pessoas", sem nunca ler o token (só `tokenHint`).
  - **Pessoas do nível** (modal Participações): admin ativo; dono aprovado da plataforma (plataforma e ofertas
    dela); dono da oferta (só a oferta). Só quem consta na lista de afiliados ou no acordo `OWN` **daquele
    nível** (na oferta, nunca a participação herdada) e está ativo; oferta avulsa não tem pixel de pessoa.
    Usa as mesmas linhas (`affiliate:`/`coproducer:` por plataforma, `affiliate-offer:`/`coproducer-offer:`
    por oferta): a versão otimista cobre o conflito com a edição da própria pessoa, e a revisão grava o
    dono/admin que alterou, sem token.
  - Afiliado: consta na lista de afiliados da plataforma ou de uma oferta dela (nunca o dono).
  - Coprodutor: consta em acordo de co-produção `OWN` da plataforma ou de uma oferta dela (nunca o dono).
  - No pixel **da oferta**, só quem consta na lista/acordo da própria oferta edita; participação herdada da
    plataforma continua usando o pixel da plataforma da pessoa e não cria pixel na oferta.

## Precedência

Uma só regra (`select-pixels.ts`), usada pelo checkout e por `GET /platforms/:tag/pixels?resolve=1`. Sem `resolve`,
o endpoint do integrador continua devolvendo todos os níveis que se aplicam, e ele decide. Do mais para o menos
específico:

1. **afiliado** > **oferta** > **plataforma**: o nível mais específico existente vence e os menos específicos
   não recebem;
2. **coprodutor** recebe junto do nível "dono" que vencer (oferta ou plataforma), mas **não** recebe quando há
   pixel de afiliado.

Dentro de uma mesma pessoa, a SimIntPay já resolve o mais específico: com `offer` válido, o pixel da pessoa
naquela oferta (se ela consta na lista da oferta) substitui o pixel dela na plataforma; sem o da oferta, vale
o da plataforma. A resposta traz um item por pessoa. Pixel da oferta é independente do da plataforma.

## Endpoints de sessão

Prefixo `/comissoes/rastreio` (neutro de propósito: bloqueadores de anúncio barram "pixel", "afiliado" e
"affiliate" no caminho). Corpo do PUT: `{ version, pixelId, capiToken? }`. Resposta:
`{ data: { version, pixelId, configured, tokenHint, updatedAt } }`. O DELETE usa `?version=<versão vista>` e
devolve o pixel vazio (`configured: false`).

- `GET|PUT|DELETE /plataformas/:platformId` e `GET|PUT|DELETE /ofertas/:id` (dono/admin, conforme acima). A
  oferta pode ser avulsa.
- `GET /meus`: plataformas em que a pessoa é afiliada e/ou coprodutora:
  `{ platformId, name, affiliate: { code, pixel } | null, coproducer: { pixel } | null }`.
- `GET /meus/ofertas`: ofertas em que a pessoa consta na lista de afiliados ou no acordo `OWN` de co-produção
  **da própria oferta** (herança da plataforma não conta), de outros donos e com plataforma ativa em que ela
  não é dona: `{ data: { offers: [{ offerId, name, roles: ('affiliate' | 'coproducer')[] }] } }`. Somente
  leitura e mínimo: sem e-mail, comprador, líquido, percentuais nem outros participantes. Vazio para dono,
  admin e conta não aprovada. É a entrada da UI para quem participa só de uma oferta (por exemplo, coprodutor
  que consta apenas no acordo da oferta e por isso não aparece no catálogo de plataformas).
- `GET /meus/:platformId` e `GET /meus/ofertas/:offerId`: papéis da pessoa naquela plataforma/oferta (403 se
  não participa). Na oferta, só a lista própria dela conta.
- `GET|PUT|DELETE /meus/:platformId/:papel` e `/meus/ofertas/:offerId/:papel`: o pixel pessoal. `:papel` é
  `indicacao` (afiliado) ou `parceria` (coprodutor); segmentos neutros pelo mesmo motivo do prefixo.

- Pessoas do nível (dono/admin; mesmo prefixo, sem "pixel" nem "afiliado" no caminho):
  - `GET /plataformas/:platformId/pessoas` e `GET /ofertas/:id/pessoas`:
    `{ data: { people: [{ ref, role, configured, pixelId, tokenHint, version }] } }`, um item por pessoa e
    papel (`role`: `affiliate` | `coproducer`), **sem e-mail, sem id de usuário e sem token**. Oferta avulsa:
    lista vazia.
  - `GET|PUT|DELETE /plataformas/:platformId/pessoas/:ref/:papel` e `/ofertas/:id/pessoas/:ref/:papel`:
    mesmo corpo, versão otimista (409) e resposta do pixel pessoal; `:papel` é `indicacao` ou `parceria`.
    404 se a pessoa não consta naquela lista e papel.
  - `ref` é opaco: SHA-256 em base64url de `pessoa:<e-mail em minúsculas>`. O modal já exibe esses e-mails ao
    dono/admin e calcula a mesma referência no navegador (`personRef`), então nenhum e-mail novo trafega.

## Endpoint servidor a servidor (contrato com o Rastrewin)

`GET /platforms/:tag/pixels?aff=<code>&offer=<offerId>&resolve=1` (todos opcionais; `resolve=1` devolve só o
conjunto vencedor da precedência), autenticado pelo token de
integração da plataforma (`x-access-token`, o mesmo de `/platforms/:tag/payments`) com o escopo
`pixels:read`. Sessão de usuário (inclusive do dono ou admin) e credencial delegada de Delivery recebem 403:
o token da CAPI nunca sai para o navegador.

```json
{
  "data": {
    "pixels": [
      {
        "level": "platform",
        "pixelId": "123456789012345",
        "capiToken": "EAAB..."
      }
    ]
  }
}
```

- `level`: `platform` | `offer` | `coproducer` | `affiliate`, nessa ordem; sem repetir `pixelId` (vence o nível
  mais geral). Pixel salvo é sempre ativo.
- `coproducer`: os coprodutores aprovados do acordo da plataforma; com `offer` válido, o acordo `OWN` da oferta
  **substitui** o da plataforma (mesma regra da liquidação). Um item por pessoa.
- `aff` (código da plataforma, `^[A-Za-z0-9_-]{3,40}$`) desconhecido, inválido, de pessoa inativa ou removida
  das listas, e `offer` desconhecida ou de outra plataforma, simplesmente não contribuem: nunca há erro.
- **Oferta avulsa** (sem plataforma ativa) nunca é devolvida: o token é de uma plataforma e a oferta só é
  resolvida por ela quando a posse a liga àquela plataforma (a mesma resolução da captura de afiliados e
  co-produção). Assim o token de uma plataforma jamais lê o pixel de oferta alheia.
- `Cache-Control: no-store`.
- `pixels:read` entra nos escopos padrão (plataformas sem `INBOUND_OPERATIONS`). Plataformas com
  `INBOUND_OPERATIONS` explícito precisam que o admin acrescente `pixels:read` (a lista substitui os
  padrões).

## Rastreio do checkout

Só a rota `?oferta=`. Fora: `?renovar`, cobrança automática, pagamento direto dos sistemas vizinhos e prévia do painel.

- **Configuração** (`Platform.checkoutTracking`, dono aprovado ou admin, versão otimista): `enabled` (padrão
  **desligado**), `events` e `consentMode`. `InitiateCheckout` e `PixCopiado` nascem desligados.
  `GET|PUT /comissoes/rastreio/plataformas/:platformId/checkout`; últimas 30 entregas em `.../checkout/entregas`,
  sem o corpo do evento.
- **Eventos**: página (`PageView`, `InitiateCheckout`, `AddToCart`, `PixCopiado`) e pagamento (`AddPaymentInfo`,
  `PixGerado`, `CartaoRecusado`, `BoletoGerado`, `Purchase`). Saem pelo Pixel do navegador e pela CAPI com o mesmo
  `event_id`, e a Meta conta uma vez. Pagamento usa `<evento em minúsculas>_<id da transação>`, igual ao Rastrewin.
- **Sinais do link**: `consent=granted|rejected`, `test=1` e `cid` (id do item principal em `content_ids`). Ficam
  fora de `Transaction.tracking`. `granted-only` exige `granted`; `unless-rejected` envia salvo recusa; recusa nunca
  envia. `test=1` só registra.
- **Afiliado**: na página, o `aff` do link; no pagamento, o afiliado gravado na venda (o da comissão).
- **Navegador**: `GET /ofertas/public/:code/rastreio?aff=` devolve só IDs de pixel, eventos e modo. Antes de carregar
  o script da Meta, o checkout tira da URL `name`, `email`, `document` e `phone` (o script envia o endereço inteiro), e
  os eventos automáticos da Meta ficam desligados. `POST .../rastreio/eventos` recebe só o nome, o UUID e o item: preço,
  itens e endereço da página vêm do servidor.
- **Contexto** (`CheckoutTrackingContext`): IP, navegador e sinais de cada cobrança nova, gravados só se a plataforma
  tem rastreio ligado; falha ali nunca impede o pagamento. Renovação não tem contexto, logo não gera evento.
- **Fila** (`PixelEventOutbox`, uma linha por evento e pixel): `PixelEventWorker` roda a cada 10 s, lê as vendas que
  mudaram de estado e envia o que venceu. O pixel é escolhido quando o evento nasce e não muda depois; o token é lido
  no envio. Pixel removido ou rastreio desligado cancela o que está na fila, sem cair para outro nível. Falha de rede
  repete uma vez em 1,5 s; depois +5, +15 e +30 min, +1, +2, +4, +8 e +12 h e a cada 12 h até 6,5 dias. Um pixel com
  falha não segura os outros.
- **Dados pessoais**: contato só com SHA-256; CPF e dados de cartão nunca. O token não é gravado na fila nem no log (o
  erro guarda só os códigos, porque a mensagem da Meta pode repetir o token). O corpo do evento some em 14 dias e o
  IP/navegador em 90.
- **Requer** `CHECKOUT_BASE_URL` ou `SIMPAY_CHECKOUT_URL` no backend (endereço da página no evento).

Pendências antes de ligar em produção: texto de privacidade e base legal (advogado) e um teste real com "Test Events".

## Interface

Botão "Pixel" em plataforma e oferta, com dois modos no mesmo diálogo "Pixel Meta":

- Dono/admin: o pixel do próprio nível (ID, token, salvar, "Remover pixel" com confirmação), sem alternar
  ativo. Dono da plataforma vê o botão também nas ofertas dela.
- Modal "Participações" (plataforma e oferta, dono/admin): à esquerda de cada afiliado e coprodutor salvo no
  nível, um indicador "Pixel Meta configurado" ou "Sem pixel Meta" (ícone e selo, não só cor; `aria-label` e
  tooltip). A linha ganha o botão "Pixel Meta de <pessoa>", que abre o diálogo "Pixel Meta de <pessoa>" com
  uma seção por papel (afiliado e/ou coprodutor): ID, token (senha, nunca preenchido de volta, branco mantém),
  salvar, "Remover pixel" com confirmação e mensagem 409. Quem ainda não foi salvo no acordo não tem
  indicador (o servidor confere a lista do nível).
- Afiliado e coprodutor (plataformas em que participam, marcadas como compartilhadas no catálogo): o mesmo
  botão abre uma seção por papel ("Meu pixel como afiliado" e "Meu pixel como coprodutor") só com os dados
  da própria pessoa. A antiga seção "Meu pixel Meta" do relatório de recebimentos foi removida (redundante) e não volta: os dois
  caminhos são a página de plataformas (botão "Pixel" nas compartilhadas) e a seção "Ofertas em que participo".
- Seção "Ofertas em que participo" na listagem de ofertas (acima da tabela, só aparece quando há alguma):
  nome da oferta, papéis (Afiliado/Coprodutor) e o botão "Pixel" em modo participante, que edita só o pixel
  pessoal daquela oferta. Cobre o afiliado e o coprodutor que constam só na oferta.

## Publicação

Aplicar `20261221150000_pixel_configs`, `20261222120000_pixel_coproducer_and_removal` e
`20261225180000_checkout_tracking` (aditivas) antes do
backend; depois o frontend e o checkout. Garantir `PLATFORM_CONFIG_ENCRYPTION_KEY` (já exigida pelas integrações) e liberar
`pixels:read` ao Rastrewin se a plataforma dele tiver `INBOUND_OPERATIONS` configurado.
