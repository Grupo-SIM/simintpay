---
id: links-legados-e-plano-pix
titulo: Links de pagamento, assinatura, boleto e plano PIX antigos (legado) e o que os substituiu
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    link de pagamento antigo,
    link de assinatura,
    boleto antigo,
    plano,
    plano PIX,
    PX-,
    links-pagamento,
    código antigo,
    migração para ofertas,
    link não funciona,
    ?code=,
    ?data=,
    adminToken,
    onde foram meus links,
    ebook,
    comunidade,
  ]
fontes:
  - plans/done/0023-migracao-completa-para-ofertas.md
  - plans/done/0025-retirada-legado-ofertas-webhooks.md
  - docs/guides/pix-plan-pagatg.md
  - docs/business-rules.md
  - backend/src/modules/offer/legacy-links.compat.controller.ts
  - backend/src/modules/offer-access/
---

# Links, planos e boletos antigos (legado) e o que os substituiu

**Objetivo**: explicar ao vendedor o que mudou: tudo agora é **oferta**.

## Pré-requisitos

- Nenhum; é um guia de referência.

## Passo a passo

1. Para criar/gerir qualquer produto, use **Ofertas** (`/ofertas`). Não existem mais telas separadas de Plano, Plano PIX, Link de pagamento, Link de assinatura e Boleto.
2. Correspondência (use o **Modelo rápido** da criação):
   - Link de pagamento -> oferta de compra única (**Link de pagamento**).
   - Link de assinatura / Plano -> oferta recorrente (**Assinatura**).
   - Boleto -> oferta com meio **Boleto** (**Boleto**).
   - Plano PIX -> acesso por créditos de dias, hoje gerido pela integração PAGATG (sem tela para o vendedor).
3. Links antigos continuam abrindo: o checkout redireciona `?code=`, `?data=`, `?value=<código>` e `PX-...` para `?oferta=`.

## Resultado/estados

- Os dados migraram para ofertas, mantendo o **mesmo id e código**; links já distribuídos seguem válidos.
- Estado atual (2026-12): código completo; produto legado removido do código. A migration que apaga as tabelas antigas foi preparada e ainda **não aplicada** em nenhum banco real (pendência do dono).

## Regras e limites

- Compatibilidade mantida por adaptadores REST (`/links-pagamento`, `/links-assinatura`, `/payments/pix-plan*`) para sistemas parceiros (ex.: AreaFlix, PAGATG).
- Os parâmetros `?data=` e `adminToken` (token de admin do link) **se perdem** no redirecionamento.
- A página de sucesso de assinatura é estática; o e-mail de acesso sai na liquidação.
- Taxa individual por link foi **descontinuada**: todo link passa a pagar a taxa da plataforma.
- **Descontinuados**: comunidade e provisionamento CONTROLE-* / BETAI.
- Coprodução e afiliados só em ofertas e plataformas.
- Webhook por link continua via URL da oferta (formato legado); ver `webhooks-notificacoes-venda`.
- Plano PIX do PAGATG: adaptador sempre ligado; crédito de dias, pausa e retomada notificam o PAGATG; falha da notificação nunca desfaz o crédito.
- Ebook: produto/financeiro tratados por manifesto próprio (não via painel de ofertas).

## Erros e mensagens comuns

- "Oferta não encontrada" -> código antigo sem equivalente, oferta desativada ou expirada.
- "Oferta não encontrada ou inativa" (funil).
- Comprador abrindo link com parâmetros antigos pode perder `data`/`adminToken`.

## Perguntas frequentes

**Cadê meus links de pagamento/planos?** Em **Ofertas**. Cada um virou uma oferta com o mesmo código.

**O link antigo que mandei ao cliente ainda funciona?** Sim, redireciona para a oferta equivalente.

**Perdi a taxa individual do meu link.** Foi descontinuada; vale a taxa da plataforma/conta.

**Cadê meu plano PIX?** É gerido pela integração PAGATG; o painel não tem tela própria. Dúvidas, falar com suporte.

**Existe aba de comunidade?** Foi descontinuada.

**Posso ainda criar link via API antiga?** Os endpoints REST legados continuam como adaptadores sobre ofertas, para integradores.

## Quando escalar para humano

- Link antigo que não resolve para nenhuma oferta.
- Cliente do PAGATG sem acesso liberado após pagar plano PIX.
- Qualquer pedido sobre dados migrados ou tabelas antigas.

## Lacunas/incertezas

- Não confirmei se o drop das tabelas legadas já foi aplicado em produção (plano 0023 diz que não aplicado em nenhum banco real em 2026-11; banco real em 2026-12-04 já não tinha as tabelas antigas segundo o guia do plano PIX). Tratar como migrado.
- Rotas do checkout para páginas de grupo/pedido (`group-pages/public/*`) podem pertencer a outro serviço.
