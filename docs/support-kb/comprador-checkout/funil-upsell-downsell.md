---
id: funil-upsell-downsell
titulo: Oferta pós-compra (upsell e downsell) com contagem regressiva
persona: comprador
area: checkout / funil de ofertas
palavras_chave:
  - upsell
  - downsell
  - oferta depois da compra
  - espere seu pedido ainda pode ficar melhor
  - última chance condição especial
  - contagem regressiva
  - esta condição expira em
  - oferta encerrada
  - fui cobrado de novo
  - sim adicionar por
  - não obrigado seguir sem esta oferta
  - cobrança no mesmo cartão sem digitar
fontes:
  - checkout/src/components/ofertas/OfferFunnelScreen.tsx
  - checkout/src/components/ofertas/useFunnelCountdown.ts
  - checkout/src/components/ofertas/offer-card-token.ts
  - checkout/src/lib/offer-funnel-model.ts
  - checkout/src/lib/offer-funnel-model.test.ts
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - backend/src/modules/offer/offer-checkout.service.ts
  - docs/business-rules.md
---

# Oferta pós-compra (upsell e downsell)

**Objetivo**
Explicar a tela que aparece logo depois de um pagamento aprovado oferecendo um produto extra, como aceitar ou recusar, e como funciona o relógio de contagem regressiva.

**Pré-requisitos**

- O pedido principal foi pago com **PIX, cartão de crédito ou cartão de débito** (boleto não participa, porque não confirma na hora).
- O vendedor configurou um upsell (e, opcionalmente, um downsell) na oferta.
- A oferta extra precisa aceitar o mesmo meio de pagamento que o comprador usou.

## Passo a passo

**Upsell (1ª oferta)**

1. Após o pagamento aprovado, abre uma tela com o selo **"Pagamento aprovado · não feche esta página"** e o título padrão **"Espere! Seu pedido ainda pode ficar melhor"** (o vendedor pode trocar por outra chamada).
2. Veja o produto, a descrição e o preço. Se há preço original maior, ele aparece riscado e com selo de desconto, junto de **"Oferta única pós-compra"**.
3. Embaixo do preço aparece a forma de cobrança: no cartão, **"1x no mesmo cartão — sem digitar de novo"**; no PIX, **"Pagamento via PIX — um novo código será gerado"**.
4. Para aceitar toque em **"Sim, adicionar por R$ X"**.
   - No cartão: aparece "Processando seu cartão…" e a cobrança é feita à vista no mesmo cartão, sem redigitar.
   - No PIX: aparece "Gerando seu PIX…" e depois o QR Code/copia e cola da nova cobrança, com "Aguardando pagamento…".
5. Para recusar toque em **"Não, obrigado. Seguir sem esta oferta"**.

**Downsell (2ª oferta, só se houve recusa do upsell e existe downsell)**

1. Abre a tela com o selo **"Seu pedido está garantido"** e o título **"Última chance: uma condição especial para você"** (ou a chamada do vendedor).
2. Aceitar: botão **"Quero por R$ X"**. Recusar: **"Não, finalizar meu pedido"**.

Ao final do funil (aceitando ou recusando), aparece a tela de sucesso com o total de tudo que foi pago (ver `tela-sucesso-oferta`).

## Resultado/estados

- **Aceitou e pagou:** a oferta extra é cobrada como compra própria (uma cobrança "filha" ligada ao pedido principal) e aparece no resumo da tela de sucesso, somada ao total ("R$ X pagos com sucesso").
- **Recusou o upsell:** vai para o downsell, se existir; senão encerra.
- **Recusou ou aceitou o downsell:** encerra o funil.
- **Contagem regressiva zerou:** aparece "Oferta encerrada", o botão de aceitar fica desabilitado e, cerca de 2 segundos depois, a oferta é recusada automaticamente (o funil segue como se tivesse tocado em recusar). Isso **não** acontece se o PIX da oferta já foi gerado ou se a cobrança está em andamento.

## Regras e limites

- Cada oferta pós-compra é cobrada **à vista (1x)** e **uma única vez por pedido**.
- O **preço cobrado** é o da oferta extra no mesmo meio de pagamento do pedido principal (PIX, débito ou crédito à vista).
- **Contagem regressiva:** opcional (o vendedor define os segundos). Começa quando a tela abre, aparece como "Esta condição expira em mm:ss" com uma barrinha de progresso, e é só visual no navegador: não é um bloqueio feito pelo servidor nem é guardada se a página for recarregada. Sem contagem configurada, não há timer e nenhum prazo é inventado.
- **Cupom não vale** em upsell/downsell.
- **Cartão reaproveitado:** para cobrar sem pedir de novo, a tela reutiliza o cartão que você acabou de digitar (gera outro token seguro de uso único). Se isso não for possível, aparece "Não foi possível reutilizar o cartão. Siga sem esta oferta."
- Se a oferta extra estiver indisponível, inativa, expirada ou não aceitar o meio de pagamento usado, o funil pula essa etapa sozinho (você não vê a tela).
- Cada oferta extra tem seu próprio material de entrega: o e-mail do upsell/downsell traz só o que foi comprado nele, sem reenviar o produto principal.
- O selo **"Pagamento protegido"** aparece no topo das telas do funil.
- **Não feche a página** durante o funil: o pedido principal já está pago, mas o resumo final só aparece ao fim dele. O acesso ao produto principal é enviado ao e-mail mesmo se a página for fechada.

## Erros e mensagens comuns

| Mensagem exata                                                                 | Causa                                          | Solução                                                         |
| ------------------------------------------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------------- |
| "Pagamento da oferta não aprovado. Você pode recusar e seguir com seu pedido." | O cartão foi recusado na oferta extra.         | Tocar em "Não, obrigado..." — o pedido principal continua pago. |
| "Não foi possível reutilizar o cartão. Siga sem esta oferta."                  | Dados do cartão não disponíveis nessa etapa.   | Recusar a oferta; comprar o extra depois pelo vendedor.         |
| "Erro ao processar o cartão" / "Erro ao tokenizar cartão"                      | Falha ao gerar o token seguro.                 | Tentar de novo ou recusar.                                      |
| "Erro ao processar pagamento"                                                  | O servidor recusou a cobrança extra.           | Recusar e seguir.                                               |
| "Erro inesperado. Tente novamente."                                            | Falha de rede.                                 | Tentar de novo.                                                 |
| "Pedido principal não aprovado"                                                | O pedido principal ainda não estava pago.      | Aguardar a confirmação e tentar.                                |
| "Pedido principal pertence a outro comprador"                                  | E-mail diferente do usado no pedido.           | Não alterar os dados no meio do funil.                          |
| "Oferta pós-compra já adquirida neste pedido"                                  | A mesma oferta extra já foi paga nesse pedido. | Nada a fazer: só pode comprar uma vez.                          |
| "Oferta não encontrada ou inativa"                                             | Oferta extra desativada.                       | Seguir sem ela.                                                 |

## Perguntas frequentes

**Pergunta:** Depois de pagar apareceu outra oferta. Já fui cobrado por ela?
**Resposta:** Não. Só é cobrado se você tocar em "Sim, adicionar por R$ X" (ou "Quero por R$ X" no downsell). O pedido principal já está pago de forma independente.

**Pergunta:** Como recuso sem pagar nada a mais?
**Resposta:** Toque em "Não, obrigado. Seguir sem esta oferta" (upsell) ou "Não, finalizar meu pedido" (downsell).

**Pergunta:** O relógio zerou. Perdi minha compra principal?
**Resposta:** Não. O relógio é só da oferta extra. Ao zerar, a oferta é recusada e você segue para o resumo do pedido já pago.

**Pergunta:** Aceitei sem querer, posso cancelar?
**Resposta:** A cobrança extra é uma compra separada. Peça reembolso conforme as regras do vendedor (ver `faq-comprador-suporte`).

**Pergunta:** Vai cobrar no mesmo cartão sem pedir os dados de novo?
**Resposta:** Sim, é isso que a tela avisa ("1x no mesmo cartão, sem digitar de novo"). A cobrança é à vista.

**Pergunta:** Paguei por PIX, por que apareceu a oferta só depois?
**Resposta:** A oferta pós-compra aparece depois da confirmação do pagamento do pedido principal. No PIX, isso ocorre quando o banco confirma.

**Pergunta:** Por que no boleto não aparece essa oferta?
**Resposta:** O boleto não confirma na hora, então o funil de um clique não funciona com ele.

## Quando escalar para humano

- Cobrança da oferta extra sem que o comprador tenha tocado em aceitar.
- Oferta extra paga e não entregue.
- Cobrança extra em duplicidade.

## Lacunas/incertezas

- Em débito, o preço do funil usa o "valor de débito" da oferta extra; não foi encontrado teste cobrindo débito no funil.
- Não está definido no código lido o que ocorre se o comprador recarregar a página no meio do funil (o estado do funil é mantido só em memória do navegador).
