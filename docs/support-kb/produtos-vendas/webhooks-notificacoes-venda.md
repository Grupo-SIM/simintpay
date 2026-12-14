---
id: webhooks-notificacoes-venda
titulo: Webhooks e notificações de venda (URL da plataforma, segredos e aviso no navegador)
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    webhook,
    WEBHOOK_URL,
    WEBHOOK_SECRET,
    assinatura HMAC,
    x-simintpay-signature,
    x-simpay-token,
    rotacionar segredos,
    INBOUND_TOKEN,
    notificação de venda,
    venda aprovada,
    push,
    notificações no navegador,
    avisar minha loja,
    integração de vendas,
    purchase_approved,
    subscription_renewed,
    não recebo webhook,
  ]
fontes:
  - frontend/src/components/platforms/components/PlatformSettingsForm.tsx
  - frontend/src/components/platforms/PlatformSettingsModal.tsx
  - frontend/src/components/platforms/PlatformManager.tsx
  - frontend/src/components/notifications/SalePushControl.tsx
  - frontend/src/lib/sale-push.ts
  - docs/central-sales-api.md
  - docs/client-push.md
  - docs/webhook-queues.md
  - docs/business-rules.md (Painel do cliente e notificações de vendas)
  - plans/done/0025-retirada-legado-ofertas-webhooks.md
---

# Webhooks e notificações de venda

**Objetivo**: receber avisos automáticos de vendas (na sua loja/sistema por webhook, e no navegador por notificação) e entender os eventos.

## Pré-requisitos

- Para webhook: ser dono de uma **plataforma** (menu **Plataformas**).
- Para notificação no navegador: conta cliente aprovada e navegador compatível (HTTPS, Web Push).

## Passo a passo

### A) Webhook da plataforma

1. Menu **Plataformas** > selecione a plataforma > botão **Configurações** (janela "Configurações - NOME").
2. Copie as credenciais da integração: **INBOUND_TOKEN**, **INBOUND_OPERATIONS** e **WEBHOOK_SECRET** (guarde em local seguro).
3. Em **WEBHOOK_URL**, informe o endereço que receberá os avisos (ex.: `https://minhaloja.com.br/webhooks/simintpay`). Vazio desativa os webhooks.
4. **Salvar** (toast "Configurações salvas"). **Descartar** fecha sem salvar.
5. Para trocar segredos: **Rotacionar segredos** > confirme em **Confirmar rotação**. Os valores anteriores são invalidados na hora; atualize sua integração.

### B) Notificação de venda no navegador

1. No topo do painel (barra superior), clique em **Ativar notificações de venda** e permita as notificações no navegador.
2. Para parar: **Desativar notificações** (por dispositivo).
3. Cada venda aprovada gera o aviso "Venda aprovada"; ao tocar, abre **Transações**.

## Resultado/estados

- O sistema envia `POST` JSON com assinatura HMAC-SHA256 do corpo no cabeçalho `x-simintpay-signature`, usando o `WEBHOOK_SECRET`. Valores em centavos.
- Eventos: `purchase_approved`, `purchase_refunded`, `purchase_partially_refunded`, `chargeback`, `refund_requested` (mediação), `card_declined`, `pix_generated`, `pix_expired`, `subscription_activated`, `subscription_renewed`, `subscription_expired`. Se a venda tem comissão de afiliado, leva `affiliate: { code, commissionCents, name? }` (sem e-mail).
- Falhas são reenviadas com espera crescente (nova tentativa em 5xx, 408, 429 ou sem resposta; 4xx definitivo não repete). Varredura a cada minuto reentrega vendas dos últimos 7 dias sem confirmação.
- Notificação no navegador: contém só o id da venda e o valor, nunca dados do comprador.

## Regras e limites

- URL `http` ou `https`, sem usuário/senha; hosts internos (localhost, redes privadas) são recusados.
- Sem `WEBHOOK_URL`/`WEBHOOK_SECRET` configurados, não há envio (descartado em silêncio).
- Nenhum CPF/documento ou cartão no payload do canal assinado.
- Estorno parcial gera `purchase_partially_refunded` (não revoga acesso); `purchase_refunded` é o estorno total.
- `subscription_expired` só sai quando o acesso acaba, não no ato do cancelamento.
- Ofertas podem ter URL própria de webhook no formato legado (valores em reais, cabeçalho `x-simpay-token` igual ao segredo da plataforma); só é definida por integração/importação, não há campo no painel.
- Push: opt-in por dispositivo; navegador e sistema precisam permitir execução em segundo plano, senão o aviso pode atrasar ou não chegar.
- Notificações também chegam a coprodutores com o valor da participação deles.

## Erros e mensagens comuns

- "URL inválida - Informe uma URL HTTP(S) sem usuário ou senha."
- "Não foi possível salvar" / "Não foi possível rotacionar" (com a descrição do erro).
- "Segredos rotacionados - Atualize as credenciais na sua integração. Valores anteriores foram invalidados."
- Push: "Este navegador não oferece notificações em segundo plano. Use um navegador compatível com HTTPS."; "Permissão de notificações não concedida. Revise as permissões do navegador."; "Não foi possível alterar notificações"; "Notificações de venda ativadas"; "Notificações desativadas neste dispositivo"; botão com dica "Navegador incompatível com Web Push".
- Servidor sem chave de push configurada: o endpoint de chave pública responde 503 (problema nosso; escalar).

## Perguntas frequentes

**Não estou recebendo os webhooks.** Confira **Plataformas** > **Configurações**: **WEBHOOK_URL** preenchido e acessível por HTTPS; **WEBHOOK_SECRET** igual ao da sua integração; seu servidor deve responder 2xx. Depois de rotacionar segredos, atualize a integração.

**Como valido a assinatura?** Calcule HMAC-SHA256 hexadecimal do corpo exato com o `WEBHOOK_SECRET` e compare com `x-simintpay-signature`.

**O webhook tem o CPF do comprador?** Não, no canal assinado não há documento.

**Rotacionei os segredos e minha loja parou.** Os valores antigos foram invalidados; copie os novos e atualize a integração.

**Como recebo aviso quando vender?** Ative **Ativar notificações de venda** na barra superior.

**Posso ter webhook por oferta?** Só via integração (adaptadores de links); o painel configura o webhook da plataforma.

**Não recebo notificação no celular.** Verifique permissões do navegador e do sistema; notificações em segundo plano podem ser bloqueadas.

## Quando escalar para humano

- Webhook configurado corretamente e sem entregas por horas.
- Pedido de reenvio de eventos antigos (histórico por `event-history` via integração).
- Erro 503 em notificações.
- Dúvidas de integração com o receptor do cliente.

## Lacunas/incertezas

- O plano 0025 lista pendências de migração do token estático `x-simpay-token` para somente assinatura; o cabeçalho ainda sai em cinco eventos para receptores legados.
- Posição exata do botão de notificações na barra superior foi inferida (componente `SalePushControl` no navbar).
