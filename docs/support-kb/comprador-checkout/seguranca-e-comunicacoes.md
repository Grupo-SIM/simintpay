---
id: seguranca-e-comunicacoes
titulo: Segurança da compra ("Pagamento protegido") e e-mails que o comprador recebe
persona: comprador
area: checkout / segurança / e-mails
palavras_chave:
  - compra protegida
  - pagamento 100% seguro
  - é seguro colocar o cartão
  - meus dados do cartão ficam salvos
  - conexão criptografada
  - lgpd
  - processado por simintpay
  - e-mail de confirmação
  - e-mails da simintpay
  - e-mail é golpe
  - golpe phishing
  - quais e-mails vou receber
fontes:
  - checkout/src/components/checkout/ui/ProtectedPill.tsx
  - checkout/src/components/checkout/ui/TrustFooter.tsx
  - checkout/src/components/checkout/CheckoutChrome.tsx
  - checkout/src/components/ofertas/OfferFunnelScreen.tsx
  - checkout/src/components/sdk.tsx
  - checkout/src/lib/payment-tracking.ts
  - checkout/src/lib/offer-subscribe-model.ts
  - backend/src/infrastructure/email/email.service.ts
  - backend/src/infrastructure/email/access-email-template.ts
  - backend/src/modules/billing-core/renewal-reminder.service.ts
  - backend/src/modules/billing-core/renewal-signature.ts
  - backend/src/modules/offer/offer-delivery.ts
---

# Segurança da compra e e-mails que o comprador recebe

**Objetivo**
Responder às dúvidas de confiança: o que significam os selos de segurança, como os dados de cartão são tratados e quais e-mails legítimos a SimIntPay envia.

**Pré-requisitos**

- Nenhum. Útil antes, durante ou depois da compra.

## Passo a passo

1. **Selos visíveis no checkout:**
   - No topo: **"Pagamento 100% seguro"** (no celular: "100% Seguro"). Nas telas de oferta pós-compra: **"Pagamento protegido"**.
   - No resumo do pedido (computador): **"Conexão criptografada de ponta a ponta."** e **"Dados tratados conforme a LGPD."**
   - No rodapé: **"Processado por Simintpay."**
2. Confira o endereço do site (https) e o domínio de quem enviou o link antes de pagar.
3. Depois de pagar, procure os e-mails descritos em "Regras e limites".

## Resultado/estados

- Os selos são informativos; a proteção real está nas práticas descritas abaixo.

## Regras e limites

**Dados de cartão**

- O cartão é digitado no checkout e transformado em um token criptografado no navegador com a chave pública do gateway. Na **compra avulsa**, o pedido de cobrança enviado à SimIntPay leva o token junto dos dados do cartão (o código do checkout inclui número, CVV, validade e titular no corpo da cobrança; ver Lacunas). Na **assinatura**, número e CVV nunca são enviados.
- Em assinatura com cobrança automática, **somente** token, últimos 4 dígitos, validade, bandeira e nome do titular são enviados; número completo, CVV e documento do titular **não saem do navegador** (a API recusa o envio de número e CVV).
- O token de compra avulsa é de uso único: no funil de upsell o cartão digitado é re-tokenizado para cada cobrança.

**Dados pessoais e rastreamento**

- Dados pessoais pedidos: nome, CPF/CNPJ, celular e e-mail, usados para emitir a cobrança e enviar o acesso (texto da tela: "Usados para emitir a cobrança e enviar seu acesso").
- O rastreamento de campanha repassa apenas origem de anúncio/afiliado (utm, fbclid, aff etc.), nunca identidade nem dados financeiros.

**Confirmação de pagamento**

- A tela de PIX/boleto é atualizada pelo servidor em tempo real; sem necessidade de enviar comprovante.

**E-mails legítimos enviados pela SimIntPay** (remetente "SIM INT PAY"):

| E-mail                                                                                                | Quando                                                      | Conteúdo                                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Entrega de acesso ("Acesso liberado: NOME")                                                           | Pagamento aprovado e vendedor configurou material           | Texto do vendedor (padrão "Seu pagamento foi aprovado. Seguem os arquivos da compra."), anexos e botão "Continuar" quando há link. |
| Lembrete de renovação ("Renove NOME: sua assinatura vence em N dias" / "vence amanhã" / "vence hoje") | Assinatura paga por PIX, 30, 7, 1 dia antes e no vencimento | Botão "Renovar agora". Rodapé: "Se você já realizou a renovação, desconsidere este e-mail."                                        |
| Lembrete de plano ("Lembrete: Seu plano NOME vence em N dias" / "Atenção: Seu plano NOME expirou")    | Plano PIX com créditos de dias, 3, 2, 1 dia antes e no dia  | Botão "Renovar Plano".                                                                                                             |

- **Pagamento confirmado:** a tela avisa "Pague até ... e você receberá a confirmação por e-mail" (boleto) e "Acesso enviado para ..." após o pagamento.
- A SimIntPay **nunca** pede senha do banco nem número completo do cartão/CVV por e-mail. O link de renovação sempre abre o checkout da SimIntPay com uma assinatura digital e só gera o PIX depois que **você** toca em "Gerar PIX para renovar".

## Erros e mensagens comuns

| Situação                                | Causa                                                     | Solução                                                                           |
| --------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| E-mail de renovação com "Link inválido" | Link alterado/incompleto.                                 | Abrir o link original; pedir novo aviso ao suporte.                               |
| Não chegou e-mail de acesso             | Spam, e-mail errado ou vendedor sem material configurado. | Ver `tela-sucesso-oferta`.                                                        |
| Receio de golpe com e-mail de renovação | Mensagem desconhecida.                                    | Não pagar por link suspeito; entrar no produto do vendedor ou contatar o suporte. |

## Perguntas frequentes

**Pergunta:** É seguro colocar meu cartão aqui?
**Resposta:** O checkout usa conexão criptografada e transforma o cartão em token antes do envio. Em assinaturas, número completo e CVV não saem do seu navegador. Mesmo assim, confira que o endereço é o do checkout oficial e que o link veio do vendedor.

**Pergunta:** Meus dados de cartão ficam guardados?
**Resposta:** Na compra avulsa, não ficam guardados para uso futuro. Na assinatura com cobrança automática, fica guardado um token (não o número), os últimos 4 dígitos e a validade, só para as renovações.

**Pergunta:** O que significa "Processado por Simintpay"?
**Resposta:** A SimIntPay é a plataforma de pagamentos que processa a cobrança. O produto e a entrega são do vendedor.

**Pergunta:** Que e-mails vou receber?
**Resposta:** O de acesso/entrega (se o vendedor configurou), e, se tiver assinatura/plano pago por PIX, os lembretes de renovação/vencimento.

**Pergunta:** Recebi um e-mail pedindo para renovar mas não tenho assinatura.
**Resposta:** Não pague e não clique. Confirme com o vendedor ou o suporte se aquele e-mail é legítimo.

**Pergunta:** Meus dados são usados para anúncios?
**Resposta:** O checkout repassa só dados de campanha (utm, fbclid, código de afiliado), não seus dados pessoais ou financeiros. A tela cita tratamento conforme a LGPD.

## Quando escalar para humano

- Suspeita de fraude ou compra não reconhecida.
- Pedido de exclusão/consulta de dados pessoais (LGPD).
- E-mail suspeito que imita a SimIntPay.

## Lacunas/incertezas

- Na compra avulsa, o corpo da cobrança enviada ao backend inclui `number` e `cvv` além do token (visto em `OfferCheckout.tsx`). Não foi verificado se o backend os descarta ou armazena; não afirmar ao comprador que "o CVV nunca chega à SimIntPay" nesse fluxo, apenas que o checkout não os guarda e que em assinatura eles não são enviados.
- O código não detalha o processo de resposta a pedidos LGPD; encaminhar ao suporte humano.
- O e-mail de "confirmação de pagamento" para compra avulsa depende do vendedor ter configurado material de entrega; não há e-mail genérico de comprovante no código lido.
- O notificador de cobrança vencida (`CHARGE_DUE`) ainda só grava em log (implementação real pendente no código).
