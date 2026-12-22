# Pixels Meta por plataforma, oferta e afiliado

A SimIntPay **só guarda e serve** pixels Meta (ID do pixel + token da API de Conversões, CAPI). Quem dispara
os eventos (navegador e CAPI) é o integrador, hoje o Rastrewin; o token também será usado no futuro pelo
rastreio do checkout. Código e implementação: `backend/src/modules/pixel/`.

## Modelo

- `PixelConfig` (chave `scopeKey` única): `platform:<platformId>`, `offer:<offerId>` ou
  `affiliate:<platformId>:<userId>`. Campos: `level` (`platform` | `offer` | `affiliate`), `pixelId`
  (`^[0-9]{5,25}$`), `tokenCipher`, `tokenHint` (`••••abcd`), `isActive`, `version`, `actorId`.
  Migration aditiva `20261221150000_pixel_configs`.
- O token é cifrado com o mesmo mecanismo dos segredos de plataforma (`encryptPlatformSecret`, AES-256-GCM,
  chave `PLATFORM_CONFIG_ENCRYPTION_KEY`). **Nunca volta em leitura de tela**: só `tokenHint` e
  `configured`. Só o endpoint servidor a servidor abaixo o devolve decifrado.
- `PixelConfigRevision`: auditoria imutável de cada versão aceita (quem alterou, `tokenChanged`, sem token).
- Afiliado é por `(platformId, userId)`, o mesmo pixel vale em todas as listas (plataforma e ofertas) em
  que a pessoa consta.

## Regras

- Criação exige o token; na edição, token em branco mantém o salvo. Versão otimista como nos acordos
  (`version` do corpo = versão salva, senão 409). `isActive: false` desativa sem apagar.
- Permissões (sessão; o token de integração **não configura**):
  - Admin ativo edita qualquer nível.
  - Dono aprovado da plataforma edita o da plataforma, o das suas ofertas e o dos afiliados dela.
  - Afiliado (consta na lista de afiliados da plataforma ou de uma oferta dela; nunca o dono) edita só o seu,
    por plataforma.
- Vale a **união** dos níveis que se aplicam à venda ou visita (plataforma + oferta + afiliado), sempre
  aditiva ao que o integrador já tem; um `pixelId` repetido sai uma só vez (vence o nível mais geral).

## Endpoints de sessão

Prefixo `/comissoes/rastreio` (neutro de propósito: bloqueadores de anúncio barram "pixel", "afiliado" e
"affiliate" no caminho). Corpo do PUT: `{ version, pixelId, capiToken?, isActive? }`. Resposta:
`{ data: { version, pixelId, configured, tokenHint, isActive, updatedAt } }`.

- `GET|PUT /comissoes/rastreio/plataformas/:platformId` e `GET|PUT /comissoes/rastreio/ofertas/:id`.
  Oferta fora de plataforma ativa: 400.
- `GET /comissoes/rastreio/plataformas/:platformId/codigos`: afiliados da plataforma e das ofertas dela
  (`code`, `name`, `pixel`), sem e-mail, para o dono ver o estado de cada um.
- `GET|PUT /comissoes/rastreio/plataformas/:platformId/codigos/:code`: dono/admin edita um afiliado pelo
  código público (nunca por e-mail ou id).
- `GET /comissoes/rastreio/meus`: plataformas em que a pessoa é afiliada (`platformId`, `name`, `code`,
  `pixel`).
- `GET|PUT /comissoes/rastreio/meus/:platformId`: o afiliado edita o próprio pixel.

## Endpoint servidor a servidor (contrato com o Rastrewin)

`GET /platforms/:tag/pixels?aff=<code>&offer=<offerId>` (ambos opcionais), autenticado pelo token de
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

- Só pixels ativos, na ordem plataforma, oferta, afiliado; sem repetir `pixelId`.
- `aff` (código da plataforma, `^[A-Za-z0-9_-]{3,40}$`) desconhecido, inválido, de pessoa inativa ou removida
  das listas, e `offer` desconhecida ou de outra plataforma, simplesmente não contribuem: nunca há erro.
- `Cache-Control: no-store`.
- `pixels:read` entra nos escopos padrão (plataformas sem `INBOUND_OPERATIONS`). Plataformas com
  `INBOUND_OPERATIONS` explícito precisam que o admin acrescente `pixels:read` (a lista substitui os
  padrões).

## Interface

Botão "Pixel" ao lado de "Participações" (plataforma e oferta, dono/admin): diálogo com o pixel do nível
e, na plataforma, a lista de afiliados com ID, situação (sem pixel, ativo, desativado) e edição. O afiliado
edita o próprio pixel por plataforma em "Meu pixel Meta", na seção "Afiliado" do relatório.

## Publicação

Aplicar `20261221150000_pixel_configs` (aditiva) antes do backend; depois o frontend. Garantir
`PLATFORM_CONFIG_ENCRYPTION_KEY` (já exigida pelas integrações) e liberar `pixels:read` ao Rastrewin se a
plataforma dele tiver `INBOUND_OPERATIONS` configurado.
