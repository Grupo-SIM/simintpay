---
id: tela-sucesso-oferta
titulo: Tela de sucesso do checkout de oferta (pagamento aprovado e acesso)
persona: comprador
area: checkout / confirmação
palavras_chave:
  - pagamento aprovado
  - pagos com sucesso
  - acesso enviado para
  - acessar meu conteúdo
  - não recebi o acesso
  - não recebi o e-mail
  - não apareceu o botão de acesso
  - comprovante da compra
  - assinatura confirmada
  - teste grátis ativado
fontes:
  - checkout/src/components/checkout/CheckoutStateScreens.tsx
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/components/ofertas/OfferRenewal.tsx
  - backend/src/modules/offer/offer-fulfillment.service.ts
  - backend/src/modules/offer/offer-delivery.ts
  - backend/src/infrastructure/email/access-email-template.ts
  - backend/src/modules/offer/offer-checkout.service.ts
---

# Tela de sucesso do checkout de oferta

**Objetivo**
Explicar o que a tela de confirmação mostra, o que é o botão "Acessar meu conteúdo", como o acesso chega por e-mail e o que fazer se não chegar.

**Pré-requisitos**

- Pagamento aprovado (PIX confirmado, cartão aprovado, boleto compensado) ou assinatura/teste grátis iniciado.

## Passo a passo

1. Após a confirmação, a tela muda sozinha (no PIX/boleto, sem precisar recarregar). Aparece o selo verde com "✓", o texto pequeno **"Pagamento aprovado"** e o título **"R$ X pagos com sucesso"**. O valor é a soma do pedido principal e das ofertas extras aceitas depois da compra.
2. Veja o **resumo**: nome do produto e valor, as ofertas extras aceitas (se houver) e a linha **"Forma"** (PIX, Cartão de crédito, Cartão de débito ou Boleto bancário). No computador também aparece o **Total**.
3. Confira a mensagem **"Acesso enviado para seu@email.com"** (o e-mail que você informou).
4. Se o vendedor configurou um endereço de entrega/área de membros, aparece o botão **Acessar meu conteúdo** (abre em nova aba).
5. Em ofertas de assinatura, o texto é diferente (ver abaixo).

## Resultado/estados

| Situação             | O que a tela mostra                                                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compra avulsa        | "Pagamento aprovado" / "R$ X pagos com sucesso" / "Acesso enviado para ..."                                                                                      |
| Assinatura paga      | "Assinatura confirmada" / "R$ X pagos com sucesso", linha "Mensal" (ou frequência), "Próxima cobrança: DD/MM/AAAA" (cartão) ou "Próximo aviso: DD/MM/AAAA" (PIX) |
| Teste grátis         | "Teste grátis ativado" / linha "Hoje R$ 0,00" / "Próxima cobrança: ..."                                                                                          |
| Já era assinante     | "Você já tem esta assinatura"                                                                                                                                    |
| Plano PIX (Telegram) | Botão "Acessar grupo no Telegram" ou "Gerando link de acesso…" / "Verifique seu e-mail para obter o link de acesso." (ver `plano-pix-telegram`)                  |
| Renovação            | "Pagamento confirmado" / "Assinatura renovada" (ou "Assinatura reativada")                                                                                       |

## Regras e limites

- **O botão "Acessar meu conteúdo" só aparece se o vendedor definiu um endereço de redirecionamento/entrega**. Sem ele, o acesso vem apenas por e-mail.
- **Entrega por e-mail:** quando o pagamento é liquidado, o sistema envia ao e-mail da compra o material configurado pelo vendedor: texto personalizado (padrão: "Seu pagamento foi aprovado. Seguem os arquivos da compra."), arquivos anexados (PDFs) e/ou um botão "Continuar" com o link de redirecionamento. O order bump vai no mesmo e-mail do produto principal; upsell/downsell enviam e-mail próprio, só com o material da oferta extra. Assunto de entrega de links: "Acesso liberado: NOME".
- **O conteúdo é do vendedor:** a SimIntPay confirma o pagamento e dispara a entrega configurada; quais arquivos, links ou acessos existem é decidido pelo vendedor. Se o vendedor não configurou nenhum material, não há e-mail de entrega.
- **O e-mail é o digitado no checkout:** erro de digitação leva o e-mail a outra caixa. Confira também a pasta de spam/lixo eletrônico.
- O funil de ofertas pós-compra aparece **antes** desta tela (ver `funil-upsell-downsell`).
- Para consultar o status de um pagamento a qualquer momento existe a página `/payment/success?reference=...` (ver `pagina-status-pagamento`).

## Erros e mensagens comuns

| Situação                                          | Causa provável                                                              | Solução                                                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Não apareceu o botão "Acessar meu conteúdo"       | O vendedor não configurou link de entrega.                                  | Procurar o e-mail de acesso; senão pedir ao vendedor.                              |
| Não chegou e-mail                                 | E-mail digitado errado, caiu em spam, ou vendedor sem material configurado. | Conferir spam e o e-mail informado; contatar o vendedor/suporte com o comprovante. |
| "Acesso enviado para ..." mas o e-mail não chegou | O texto é informativo; a entrega depende do vendedor ter material.          | Idem.                                                                              |

## Perguntas frequentes

**Pergunta:** Paguei e não recebi o acesso/produto. O que fazer?
**Resposta:** (1) Confira se a tela mostrou "pagos com sucesso". (2) Procure o e-mail no endereço informado, inclusive spam. (3) Use o botão "Acessar meu conteúdo", se existir. (4) Se nada, fale com o vendedor, que define e entrega o produto, e depois com o suporte da SimIntPay com comprovante, e-mail usado e horário.

**Pergunta:** Digitei o e-mail errado. E agora?
**Resposta:** Contate o suporte/vendedor informando o e-mail correto e o comprovante, para reenvio do acesso. O checkout não permite editar o e-mail depois do pagamento.

**Pergunta:** A tela de sucesso fechou sem querer. Perdi o acesso?
**Resposta:** Não. O acesso é enviado por e-mail e a compra permanece registrada.

**Pergunta:** Onde vejo o comprovante?
**Resposta:** O e-mail de confirmação/entrega faz esse papel; o status do pagamento também pode ser visto em `/payment/success?reference=ID` (ver `pagina-status-pagamento`). A SimIntPay não emite nota fiscal do produto: isso é do vendedor.

**Pergunta:** O que significa "Próximo aviso"?
**Resposta:** Em assinatura paga por PIX, é a data em que você será avisado por e-mail para pagar o próximo ciclo.

**Pergunta:** Comprei um item extra depois da compra e o total ficou maior. É normal?
**Resposta:** Sim: o total da tela soma o pedido principal e as ofertas extras que você aceitou.

## Quando escalar para humano

- Pagamento aprovado há mais de 30 minutos e nenhum e-mail ou acesso (depois de checar spam e o vendedor).
- Valor "pago com sucesso" diferente do cobrado.
- Acesso liberado a e-mail errado.

## Lacunas/incertezas

- O texto exato do e-mail de entrega pode ser customizado pelo vendedor; só o padrão é conhecido.
- Não há no checkout um botão de "reenviar e-mail de acesso" para o comprador.
