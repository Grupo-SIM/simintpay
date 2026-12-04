---
id: pre-preenchimento-e-links
titulo: Links do checkout, dados pré-preenchidos, links antigos e rastreamento
persona: comprador
area: checkout / links
palavras_chave:
  - link de pagamento inválido
  - este link não contém os dados do pagamento
  - solicite um novo link ao vendedor
  - dados já preenchidos no checkout
  - link antigo não funciona
  - checkout abriu com meus dados
  - utm rastreamento
  - cookies fbclid
  - link de afiliado
  - prévia do checkout
fontes:
  - checkout/src/components/CheckoutRouter.tsx
  - checkout/src/proxy.ts
  - checkout/src/lib/legacy-offer-redirect.ts
  - checkout/src/lib/legacy-offer-redirect.test.ts
  - checkout/src/lib/offer-buyer-prefill.ts
  - checkout/src/lib/offer-buyer-prefill.test.ts
  - checkout/src/lib/payment-tracking.ts
  - checkout/src/lib/payment-tracking.test.ts
  - checkout/src/lib/payment-link-preview.ts
  - checkout/README.md
---

# Links do checkout, pré-preenchimento e rastreamento

**Objetivo**
Explicar como o endereço (link) do checkout funciona, por que alguns campos já vêm preenchidos, o que acontece com links antigos e que informações de campanha são repassadas.

**Pré-requisitos**

- Um link de checkout enviado pelo vendedor, por parceiro ou pelo painel.

## Passo a passo

1. Abra o link. O checkout mostra "Carregando…" e decide a tela pelo endereço:
   - com `?oferta=CODIGO` -> checkout da oferta (ver fluxos de PIX, cartão, boleto);
   - com `?oferta=CODIGO&renovar=...&sig=...` -> tela de renovação (ver `renovacao-assinatura`);
   - com `?value=...&orderId=...` ou `?id=...` -> pagamento direto de sistemas parceiros (ver `pagamento-direto-parceiro`);
   - sem nada disso -> tela "Link de pagamento inválido".
2. Se alguns campos (nome, e-mail, CPF/CNPJ, celular) já aparecem preenchidos, é porque o parceiro ou vendedor enviou esses dados no link. Confira e corrija se necessário.
3. Prossiga normalmente com o pagamento.

## Resultado/estados

- Link válido: abre a oferta.
- Link sem dados: tela vermelha com o título **"Link de pagamento inválido"** e o texto **"Este link não contém os dados do pagamento. Solicite um novo link ao vendedor."**
- Oferta inexistente/inativa/expirada: tela "Oferta não encontrada" com "Esta oferta não está disponível."

## Regras e limites

- **Links antigos:** parâmetros de versões anteriores (`simLinkCode`, `simPlanCode`, `simBoletoCode`, `subscriptionLinkCode`, `linkCode`, `subscriptionCode`, `ofertaCode`, `code`, `data` e `value` com código) são **redirecionados automaticamente** para `?oferta=CODIGO`. É uma compatibilidade permanente: o comprador não precisa fazer nada. Um `?value=` numérico (valor em centavos) não é reescrito: é pagamento direto.
- **Pré-preenchimento:** o link pode trazer `name`, `email`, `document` e `phone`. O CPF/CNPJ e o celular são formatados na tela; se o celular vier com DDI 55 (12 ou 13 dígitos), o 55 é removido. Esses dados só preenchem o formulário; você pode editá-los antes de pagar.
- **Nunca coloque dados financeiros ou pessoais reais em links que você compartilha**: os campos pré-preenchidos ficam visíveis na barra de endereço.
- **Rastreamento de campanha:** o checkout repassa à SimIntPay somente informações de origem da campanha: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `src`, `fbclid`, `fbc`, `fbp` (limite de 500 caracteres cada), cookies `_fbc`/`_fbp` quando existirem e o código de afiliado (`aff` ou `ref`, 3 a 40 letras, números, `_` ou `-`). Nunca repassa dados de identidade ou financeiros.
- **Afiliado:** se o link tem código de afiliado válido, ele é registrado na compra; o preço para o comprador não muda por isso.
- **Prévia do vendedor:** existem telas `/preview/offer`, `/preview/funnel` e `/preview/payment-link` usadas pelo painel do vendedor para visualizar o checkout. Nelas nada é cobrado, nenhum PIX é gerado e os botões finais ficam desativados. Se o comprador cair numa prévia, deve pedir o link real ao vendedor.
- **Idiomas e moeda:** valores em real (BRL), formato brasileiro.

## Erros e mensagens comuns

| Mensagem exata                                                                                                  | Causa                                              | Solução                        |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------ |
| "Link de pagamento inválido" / "Este link não contém os dados do pagamento. Solicite um novo link ao vendedor." | Endereço sem `oferta`, `value`, `orderId` ou `id`. | Pedir novo link ao vendedor.   |
| "Oferta não encontrada" / "Esta oferta não está disponível."                                                    | Código inexistente, oferta inativa ou expirada.    | Pedir novo link.               |
| "Link inválido" / "Este link é inválido ou expirou. Peça um novo aviso ao suporte."                             | Link de renovação adulterado ou mal copiado.       | Abrir o link direto do e-mail. |

## Perguntas frequentes

**Pergunta:** O link que recebi não abre / dá "Link de pagamento inválido".
**Resposta:** O endereço está incompleto (sem o código da oferta). Peça um novo link ao vendedor e abra-o por inteiro, sem cortar parte do endereço.

**Pergunta:** Por que já estão preenchidos meus dados?
**Resposta:** O vendedor ou parceiro enviou seu nome, e-mail, CPF/CNPJ e celular no link para agilizar. Você pode alterá-los. Confirme que o e-mail está correto, pois o acesso será enviado a ele.

**Pergunta:** Meu link antigo ainda funciona?
**Resposta:** Sim. Links de versões antigas são convertidos automaticamente para o endereço atual da oferta.

**Pergunta:** O checkout sabe de onde eu vim (anúncio, afiliado)?
**Resposta:** Ele repassa apenas dados de campanha (utm, código de afiliado, identificadores de anúncio). Não repassa seus dados pessoais nem financeiros nesses campos.

**Pergunta:** Caí numa página que diz "prévia". Posso pagar ali?
**Resposta:** Não. É apenas visualização do vendedor; os botões de pagamento ficam desativados.

**Pergunta:** O código de afiliado muda meu preço?
**Resposta:** Não. Serve para o vendedor/afiliado serem creditados pela venda.

## Quando escalar para humano

- Link recém-enviado pelo vendedor que mesmo completo retorna oferta indisponível (o vendedor precisa checar se a oferta está ativa).
- Dados pessoais de outra pessoa aparecendo pré-preenchidos.

## Lacunas/incertezas

- A lista exata de origens que podem abrir a prévia é configurada no ambiente (`CHECKOUT_PREVIEW_PARENT_ORIGINS`); não impacta o comprador.
- Não foi encontrada validação de dígito verificador de CPF/CNPJ na tela de oferta (apenas contagem de dígitos).
