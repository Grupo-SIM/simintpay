---
id: faq-comprador-suporte
titulo: Perguntas típicas do comprador (acesso, reembolso, cancelamento, fatura, prazos)
persona: comprador
area: suporte ao comprador
palavras_chave:
  - não recebi o produto
  - não recebi o acesso
  - quero reembolso
  - como pedir estorno
  - cancelar assinatura
  - cobrança no cartão com nome diferente
  - não reconheço a cobrança
  - prazo de compensação do boleto
  - pix expirou
  - cobrança duplicada
  - quem é o vendedor
  - trocar e-mail da compra
  - nota fiscal
  - falar com suporte
fontes:
  - checkout/src/components/checkout/CheckoutStateScreens.tsx
  - checkout/src/app/payment/success/page.tsx
  - checkout/src/components/ofertas/OfferBoleto.tsx
  - checkout/src/components/ofertas/PixPayment.tsx
  - backend/src/modules/offer/offer-fulfillment.service.ts
  - backend/src/modules/offer/offer-delivery.ts
  - backend/src/modules/offer/offer-renewal.service.ts
  - docs/business-rules.md
  - docs/webhook-queues.md
---

# Perguntas típicas do comprador

**Objetivo**
Reunir respostas curtas e diretas às dúvidas mais comuns do comprador, deixando claro o que a SimIntPay faz e o que é responsabilidade do vendedor.

**Pré-requisitos**

- Ter o comprovante, o e-mail usado na compra e a data/valor do pagamento à mão.

## Passo a passo (como a SimIntPay e o vendedor se dividem)

1. **SimIntPay** é a plataforma que processa o pagamento (PIX, cartão, boleto), confirma a cobrança, dispara a entrega configurada pelo vendedor e registra estornos.
2. **Vendedor** é quem vende o produto: define preço, parcelas, cupons, ofertas extras, o que será entregue (arquivos, links, grupo), política de garantia/reembolso e o cancelamento de assinaturas.
3. Para qualquer problema, siga a ordem: (a) conferir o status do pagamento; (b) conferir e-mail/spam; (c) falar com o vendedor sobre produto/acesso/garantia; (d) acionar o suporte da SimIntPay com os dados da compra quando for sobre cobrança, confirmação ou estorno.

## Resultado/estados

- Pagamento aprovado e entregue: nada a fazer.
- Pagamento aprovado e sem entrega: contatar vendedor e, se necessário, suporte.
- Reembolso: acompanhado por status "Reembolso em Processamento" e depois "Pagamento Reembolsado" (ver `pagina-status-pagamento`).

## Regras e limites

- **Entrega:** definida e configurada pelo vendedor. A SimIntPay envia o e-mail de acesso na confirmação do pagamento se houver material configurado e mostra o botão "Acessar meu conteúdo" se houver link.
- **Reembolso/estorno:** a decisão e a política (prazo de garantia, motivos) são do **vendedor**. Quando o estorno é feito, a SimIntPay registra o status (parcial ou total), reverte os valores do vendedor/parceiros e o dinheiro retorna ao comprador pelo meio original (PIX para a conta de origem; cartão na fatura). A tela informa: "O reembolso pode levar de 5 a 10 dias úteis para aparecer na sua conta, dependendo do seu banco."
- **Estorno parcial:** o pagamento continua aprovado e fica registrado o valor já devolvido.
- **Chargeback:** contestação feita pelo titular junto ao banco; o pagamento fica com status "Chargeback" e exige contato com o suporte.
- **Cancelamento de assinatura:** não há botão de cancelar para o comprador no checkout. O vendedor gerencia (pausa, retomada, desativação). Cancelar interrompe cobranças futuras.
- **Prazos de pagamento:** PIX vale cerca de 24 horas (a tela mostra a contagem); boleto vence conforme a oferta (de 0 a 90 dias, padrão 3) e compensa em até 2 dias úteis após o pagamento; cartão aprova na hora ou é recusado.
- **Fatura do cartão:** o nome exibido é o definido pela adquirente/gateway; pode diferir da marca do produto.
- **Troca de e-mail:** o acesso é enviado ao e-mail digitado; não há edição pelo comprador após o pagamento.

## Erros e mensagens comuns

| Situação                     | Causa                       | Solução                                  |
| ---------------------------- | --------------------------- | ---------------------------------------- |
| "Pagamento Falhou"           | Recusa/falha.               | Tentar novamente com outro meio.         |
| "Pagamento Expirado"         | PIX/cobrança venceu.        | Novo pedido.                             |
| "Link inválido" na renovação | Link adulterado/incompleto. | Abrir link original ou pedir novo aviso. |
| "Status Desconhecido"        | Status não reconhecido.     | Suporte com a referência.                |

## Perguntas frequentes

**Pergunta:** Paguei e não recebi o produto/acesso. O que faço?
**Resposta:** 1) Veja se a tela mostrou "pagos com sucesso" ou o status "Pagamento Aprovado!". 2) Procure o e-mail no endereço informado (inclusive spam). 3) Use o botão "Acessar meu conteúdo", se aparecer. 4) Fale com o vendedor, que define e entrega o produto. 5) Se o vendedor não resolver ou o pagamento não consta como aprovado, acione o suporte da SimIntPay com comprovante, e-mail usado, data/hora e valor.

**Pergunta:** Como peço reembolso (estorno)?
**Resposta:** Peça primeiro ao vendedor do produto, dentro da garantia que ele oferece; o reembolso é autorizado por ele. A SimIntPay executa/registra o estorno e a página de status passa por "Reembolso em Processamento" até "Pagamento Reembolsado". O valor volta pelo mesmo meio: PIX na conta de origem; cartão na fatura, em geral de 5 a 10 dias úteis conforme o banco. Se o vendedor não responder, acione o suporte da SimIntPay com o comprovante.

**Pergunta:** Como cancelo minha assinatura?
**Resposta:** Peça o cancelamento ao vendedor (o checkout não tem cancelamento pelo comprador). Ao cancelar, as próximas cobranças deixam de acontecer. Para assinaturas por PIX, basta não pagar o aviso de renovação, mas peça o cancelamento formal para evitar suspensão e pendências. Ciclos já pagos só são devolvidos se o vendedor aprovar reembolso.

**Pergunta:** A cobrança no meu cartão apareceu com nome diferente. O que é?
**Resposta:** O nome na fatura é definido pela adquirente/gateway e pode não ser o nome do produto ou vendedor. Compare data, valor e parcelas com sua compra. Se não reconhecer, procure o suporte com data, valor e os últimos 4 dígitos do cartão, para identificarmos o pedido; antes de contestar no banco, evite um chargeback para não travar o processo.

**Pergunta:** Quanto tempo o boleto demora para compensar?
**Resposta:** Pode levar até 2 dias úteis depois do pagamento (texto da tela do boleto). O acesso é liberado após a compensação.

**Pergunta:** Meu PIX expirou. O que faço?
**Resposta:** Volte ao link da oferta e gere um novo PIX. Não pague código vencido. Em renovação de assinatura, use "Gerar novo PIX".

**Pergunta:** Fui cobrado duas vezes.
**Resposta:** Veja se foram pedidos diferentes (por exemplo, uma oferta extra aceita após a compra, que é cobrança separada). Se for duplicidade do mesmo pedido, acione o suporte com os dois comprovantes.

**Pergunta:** Quero nota fiscal.
**Resposta:** A nota do produto é emitida pelo vendedor. O comprovante de pagamento é o e-mail de confirmação e a página de status.

**Pergunta:** Errei o e-mail na compra.
**Resposta:** Informe ao suporte/vendedor o e-mail correto com o comprovante para redirecionar o acesso. O checkout não permite editar depois do pagamento.

## Quando escalar para humano

- Pagamento debitado sem aprovação ou sem acesso após contato com o vendedor.
- Pedido de reembolso sem resposta do vendedor; estorno concluído sem retorno do dinheiro após 10 dias úteis.
- Chargeback, mediação ou suspeita de fraude.
- Cobrança duplicada ou recorrente indevida após cancelamento.
- Assinatura "encerrada ou suspensa" que o comprador quer reativar.

## Lacunas/incertezas

- Não há no código lido um fluxo de "pedido de reembolso" iniciado pelo comprador; a orientação (pedir ao vendedor, SimIntPay registra o estorno) é inferida dos status e das regras de estorno em `docs/business-rules.md`.
- A política de garantia (ex.: prazos como 7 dias) não é definida no sistema; é do vendedor/lei aplicável e não consta no código.
- Quem opera o estorno (painel do vendedor ou administração SimIntPay) não está detalhado para o comprador.
- O nome exato exibido na fatura do cartão não é configurado no código do checkout.
