---
id: integ-criar-plataforma-e-tokens
titulo: Criar plataforma e obter/rotacionar tokens de integração (INBOUND_TOKEN, WEBHOOK_SECRET)
persona: integrador
visibilidade: integrador
area: integracoes/credenciais
palavras_chave:
  [
    INBOUND_TOKEN,
    WEBHOOK_SECRET,
    WEBHOOK_URL,
    rotacionar segredos,
    token de integração,
    x-access-token,
    credenciais,
    configurações da plataforma,
    PlatformIntegration,
  ]
fontes:
  - backend/src/presentation/controllers/platform-integrations.controller.ts
  - backend/src/modules/platform-integrations/platform-integration-keys.ts
  - backend/src/modules/platform-core/platform-context.service.ts
  - frontend/src/components/platforms/components/PlatformSettingsForm.tsx
  - docs/business-rules.md
---

# Criar plataforma e gerenciar credenciais de integração

**Objetivo**
Mostrar ao desenvolvedor como a plataforma é criada, onde ficam as credenciais da integração e como rotacioná-las.

**Pré-requisitos**

- Conta cliente ativa (dono) ou administrador. Veja `admin-plataformas-donos` para criar a plataforma ("Criar plataforma").

## Passo a passo

1. Dono abre a plataforma no painel e clica em "Configurações" (diálogo "Configurações — <nome>").
2. A tela mostra `INBOUND_TOKEN`, `INBOUND_OPERATIONS`, `WEBHOOK_SECRET` (cada um com botão "Copiar") e o campo `WEBHOOK_URL`. Texto: "Use estas credenciais na integração da plataforma. Guarde token e ...".
3. Clique em "Rotacionar segredos" e confirme ("Invalidar token e segredo anteriores e gerar novos?" > "Confirmar rotação"). Toast "Segredos rotacionados": valores anteriores deixam de valer. O botão também gera as credenciais quando ainda não existem.
4. Informe `WEBHOOK_URL` (HTTP(S) sem usuário/senha; vazio desativa envio de webhooks). URL inválida: "URL inválida - Informe uma URL HTTP(S) sem usuário ou senha."
5. APIs (sessão de usuário, nunca token de integração): `GET /platforms/:id/integrations` (valores mascarados `********`), `GET /platforms/:id/integrations/settings`, `POST /platforms/:id/integrations/credentials/rotate`, `PUT /platforms/:id/integrations/:key` com `{ "value": "..." }` (`null` remove). `:id` aqui é o id da plataforma.
6. Chamar a API de integração: use o header `x-access-token: <INBOUND_TOKEN>` nas rotas `/platforms/:tag/...`.

## Resultado/estados

- `INBOUND_TOKEN` autentica somente a plataforma vinculada e seu dono atual. Transferir o dono **não** reemite token.
- Segredos são cifrados (AES-256-GCM); o token também tem hash SHA-256 para autenticação. Leituras de listagem nunca devolvem segredo; a tela "Configurações" exibe os valores ao dono autenticado.
- Chaves configuráveis: `EXTERNAL_DATABASE_URL`, `DOM_PUBLIC_KEY`, `BACKEND_URL`, `INTERNAL_TOKEN`, `API_TOKEN`, `API_URL`, `WEBHOOK_URL`, `WEBHOOK_SECRET`, `ENABLE_DOM_SYNC`, `EMAIL_LOGO_URL`, `ENTRY_LINK_ID`, `CLAIM_SOURCE_USER_ID`, `INBOUND_TOKEN`, `INBOUND_OPERATIONS`, `LEGACY_MERCHANT_KEYS`, `DOM_WEBHOOK_SECRET`, `MACHINE_SERIALS`, `MACHINE_DOCUMENTS`, `OFFER_HASH`, `WEBHOOK_RELAXED`.
- Alterações recarregam o cache; o cache também renova a cada 30 segundos.

## Regras e limites

- Somente **admin** altera `EXTERNAL_DATABASE_URL`, `CLAIM_SOURCE_USER_ID`, `INBOUND_TOKEN`, `INBOUND_OPERATIONS`, `LEGACY_MERCHANT_KEYS`.
- Credencial de uma plataforma nunca é usada como fallback por outra.
- Token de entrada permite apenas as operações (escopos) liberadas; ver `integ-escopos-inbound-operations`.
- Plataforma ou dono inativo = token deixa de autenticar.
- Nunca compartilhe token/segredo por e-mail, chat ou prints; o chatbot nunca pede esses valores.

## Erros e mensagens comuns

- 401 "Credencial obrigatória" -> faltou `x-access-token`.
- 401 "Credencial inválida para plataforma" -> token de outra plataforma ou rotacionado.
- 403 "Credencial sem permissão para operação" -> escopo não liberado.
- 403 "Plataforma ou dono inativo" -> reativar plataforma/dono.
- 404 "Plataforma não cadastrada".
- 403 "Exige sessão de usuário" -> tentou gerir integrações com token.
- 403 "Acesso negado" / "Conta inativa".
- 403 "Associação exige administrador" -> chave restrita ao admin.
- 400 "Configuração desconhecida" -> chave inexistente.
- Toasts "Não foi possível rotacionar" / "Não foi possível salvar".

## Perguntas frequentes

1. **Perdi o token.** Rotacione os segredos e atualize a integração; os antigos ficam inválidos.
2. **Rotacionar quebra a integração?** Sim, até atualizar o token/segredo no seu sistema.
3. **Posso ter token diferente por ambiente?** Não há esse recurso no código lido; é um token por plataforma.
4. **Por que 403 após trocar de dono?** O token continua da plataforma, mas a plataforma/dono precisa estar ativo.
5. **O que é `WEBHOOK_SECRET`?** Segredo para assinar/validar webhooks (ver `integ-webhooks-canonicos`).
6. **Quem pode ver o token?** O dono autenticado (e admin).

## Quando escalar

- Perda de acesso ao painel do dono, necessidade de alterar `INBOUND_OPERATIONS` (só admin), suspeita de vazamento de credencial: engenharia/admin.

## Lacunas/incertezas

- Autenticação por JWT em `/platforms/:tag/...` existe para donos/admin (header Authorization); detalhes de expiração não foram verificados.
