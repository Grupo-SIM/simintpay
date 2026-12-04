---
id: plataforma-credenciais-webhook
titulo: Credenciais de integração e webhook da plataforma
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    integração,
    credenciais,
    token,
    INBOUND_TOKEN,
    WEBHOOK_SECRET,
    WEBHOOK_URL,
    rotacionar segredos,
    webhook,
    configurações da plataforma,
    URL inválida,
    desativar webhook,
    segredo vazou,
    API da plataforma,
  ]
fontes:
  - frontend/src/components/platforms/PlatformSettingsModal.tsx
  - frontend/src/components/platforms/components/PlatformSettingsForm.tsx
  - frontend/src/components/platforms/components/PlatformCredentialField.tsx
  - backend/src/presentation/controllers/platform-integrations.controller.ts
---

# Credenciais de integração e webhook

## Objetivo

Obter o token e o segredo usados na integração técnica da sua plataforma com a SimIntPay e definir para onde enviamos avisos (webhook).

## Pré-requisitos

Ser dono da plataforma (não coprodutor nem afiliado) e ter pelo menos uma plataforma em **Plataformas**. Normalmente quem integra é o desenvolvedor da loja.

## Passo a passo

1. Em **Plataformas**, selecione a plataforma e clique em **Configurações**. Abre "Configurações — NOME".
2. Veja as credenciais: **INBOUND_TOKEN**, **INBOUND_OPERATIONS** e **WEBHOOK_SECRET**. Guarde token e segredo em local seguro.
3. Para gerar novos: clique em **Rotacionar segredos** e confirme em "Invalidar token e segredo anteriores e gerar novos?" (botão "Confirmar rotação"). Toast: "Segredos rotacionados - Atualize as credenciais na sua integração. Valores anteriores foram invalidados."
4. Em **WEBHOOK_URL**, informe o endereço que receberá os avisos (ex.: `https://minhaloja.com.br/webhooks/simintpay`). Deixe vazio para desativar o envio de webhooks.
5. Clique em **Salvar** (toast "Configurações salvas") ou **Descartar** para fechar sem salvar.

## Resultado/estados

- Rotação aplicada na hora; descartar a janela não restaura as credenciais anteriores. Também gera token e segredo quando ainda não existiam.
- Janela com erro mostra "Não foi possível carregar configurações." e botão "Tentar novamente".

## Regras e limites

- WEBHOOK_URL deve ser HTTP ou HTTPS, sem usuário ou senha na URL.
- Só o dono (ou administração) acessa; coprodutor e afiliado não veem o botão Configurações.
- Após rotacionar, a integração antiga para de funcionar até ser atualizada.

## Erros e mensagens comuns

- "URL inválida: Informe uma URL HTTP(S) sem usuário ou senha." -> endereço mal formado.
- "Não foi possível salvar" / "Não foi possível rotacionar" + motivo -> falha no servidor.
- "Acesso negado" / "Conta inativa" / "Plataforma não encontrada" -> não é o dono, conta inativa ou plataforma inexistente.
- "Exige sessão de usuário" -> uso por credencial de integração em vez de login.

## Perguntas frequentes

**Onde pego o token da minha plataforma?** Plataformas > Configurações.

**Meu segredo vazou, o que faço?** Clique em Rotacionar segredos e atualize a integração.

**Como desativo o webhook?** Esvazie o campo WEBHOOK_URL e salve.

**Rotacionei e a integração parou.** Esperado: copie os novos valores para a integração.

**Meu sócio (coprodutor) não vê Configurações.** Só o dono vê.

**Posso usar `http://`?** Sim, HTTP ou HTTPS são aceitos; prefira HTTPS.

## Quando escalar para humano

- Problemas técnicos de integração (webhook não chega, assinatura inválida).
- Outras chaves de integração (acesso administrativo apenas).
