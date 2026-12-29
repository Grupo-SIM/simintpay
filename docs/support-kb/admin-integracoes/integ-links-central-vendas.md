---
id: integ-links-central-vendas
titulo: Links de pagamento e API de vendas da Central (/platforms/:tag/links)
persona: integrador
visibilidade: integrador
area: integracoes/links
palavras_chave:
  [
    links,
    POST /platforms/:tag/links,
    checkoutUrl,
    idempotency-key,
    links:write,
    PDF,
    event-history,
    pricing/simulation,
    tracking,
    utm,
    afiliado,
    aff,
    SIMPAY_CHECKOUT_URL,
  ]
fontes:
  - backend/src/modules/platform-core/platform-links.controller.ts
  - backend/src/modules/platform-core/platform-sales-events.controller.ts
  - docs/central-sales-api.md
  - docs/afiliados.md
---

# Links de pagamento e API de vendas (Central)

**Objetivo**
Criar links de checkout por plataforma, anexar PDFs de entrega e consultar histórico de eventos.

**Pré-requisitos**

- `x-access-token` com `links:write`/`links:read` (liberados nos padrões; se `INBOUND_OPERATIONS` for explícito, devem constar). `WEBHOOK_SECRET` cadastrado e `SIMPAY_CHECKOUT_URL` configurado no ambiente da SimIntPay.

## Passo a passo

1. Criar: `POST /platforms/:tag/links` com header **`idempotency-key`** (obrigatório) e corpo no formato `CreatePaymentLinkDto`. Retorna `data` e `checkoutUrl`. Id do link é estável por plataforma + chave.
2. Consultar/editar: `GET /platforms/:tag/links/:id`, `PATCH /platforms/:tag/links/:id` (isolamento por dono + tag).
3. Anexar arquivos: `POST /platforms/:tag/links/:id/files` (multipart `files`, qualquer formato, até 100 MB, máximo 10 por oferta; header `x-amount-cents` quando exigido).
4. Simular preço: `GET /platforms/:tag/pricing/simulation?amountCents=` (`reports:read`), mesma política de juros da criação.
5. Cobrança canônica vinculada: `POST /platforms/:tag/payments` com `linkId` (link ativo, da plataforma e de mesmo valor).
6. Histórico: `GET /platforms/:tag/event-history?cursor=` (`events:read`), páginas de 100 snapshots; o stream SSE `/events` continua disponível.
7. Tracking no checkout PIX/cartão: `utm_*`, `src`, `fbclid`, `fbc`, `fbp` (até 500 caracteres cada); `aff` (alias `ref`) identifica afiliado.

## Resultado/estados

- E-mails com PDFs só após venda `COMPLETED`. Falha de SMTP retenta (entrega pelo menos uma vez, pode repetir).
- Histórico anterior à criação do segredo não reenvia e-mails antigos.
- Webhook de oferta/link: ver `integ-webhooks-canonicos`.

## Regras e limites

- Mínimo do link: R$ 14,99. Juros ao comprador seguem a política.
- Dono, plataforma e adquirente vêm do contexto; corpo não escolhe esses campos ("Plataforma definida pela credencial").
- Tracking não aceita campos financeiros.
- Links não aceitam override individual de juros, cashback ou taxa de débito.

## Erros e mensagens comuns

- 400 "idempotency-key obrigatório" -> faltou o header.
- 400 "Plataforma definida pela credencial" -> enviou tag/dono no corpo.
- 400 "Checkout não configurado" -> falta configuração de checkout no ambiente; engenharia.
- 400 "Envie PDFs" / "Apenas PDFs" -> arquivo inválido.
- 400 "x-amount-cents inválido".
- 403 "Credencial sem permissão para operação" -> faltou `links:write`/`links:read`.

## Perguntas frequentes

1. **Criei o mesmo link duas vezes.** Reutilize a mesma `idempotency-key` para obter o mesmo link.
2. **PDF não chegou ao comprador.** Só após `COMPLETED`; verifique SMTP/spam.
3. **Como atribuir comissão a afiliado?** `aff` no tracking; código inválido é ignorado sem erro.
4. **Link com valor diferente do pagamento.** `linkId` exige mesmo valor.
5. **Dá para recuperar vendas passadas?** `event-history` com `cursor`.

## Quando escalar

- Checkout não configurado, e-mail com PDF não entregue após SMTP ok, link não abre: engenharia.

## Lacunas/incertezas

- Esquema completo do `CreatePaymentLinkDto` não foi lido; consulte o OpenAPI do backend.
