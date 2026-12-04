---
id: pagamento-pix-oferta
titulo: Pagar uma oferta ou link de pagamento por PIX
persona: comprador
area: checkout / PIX
palavras_chave:
  - como pagar com pix
  - qr code pix
  - pix copia e cola
  - copiar código pix
  - o pix expirou
  - paguei o pix e não confirmou
  - quanto tempo tem o pix
  - esta tela atualiza sozinha
  - aguardando pagamento
  - pix não gerou
fontes:
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/components/ofertas/PixPayment.tsx
  - checkout/src/lib/offer-checkout-model.ts
  - checkout/src/lib/offer-renewal-model.ts
  - checkout/src/components/checkout/ui/use-countdown.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - backend/src/infrastructure/http/api-dom.client.ts
  - backend/src/infrastructure/http/dom-pix-expire.ts
  - backend/src/presentation/controllers/checkout.controller.ts
  - docs/webhook-queues.md
---

# Pagar uma oferta ou link de pagamento por PIX

**Objetivo**
Explicar ao comprador como gerar e pagar o PIX no checkout da SimIntPay (endereço com `?oferta=...`), como a tela confirma o pagamento e o que fazer se o PIX vencer.

**Pré-requisitos**

- O vendedor precisa ter ativado PIX na oferta. Se o PIX não aparece em "Forma de pagamento", aquela oferta não aceita PIX.
- Dados pessoais preenchidos: nome completo, CPF ou CNPJ, celular com DDD e e-mail (ver seção de regras).
- Um app de banco com Pix no celular (ou o código copia e cola para pagar de outro dispositivo).

## Passo a passo

O checkout tem 3 etapas no celular (Pedido, Dados, Pagamento). No computador tudo aparece numa tela só.

1. Abra o link que o vendedor enviou. A tela mostra "Carregando a oferta…" e depois o resumo do pedido (nome do produto, preço, "Pagamento único" ou a frequência da assinatura).
2. No celular, toque em **Continuar**. Em seguida preencha os campos: **Nome completo**, **CPF / CNPJ**, **Celular** (prefixo +55) e **E-mail**. Toque em **Continuar para pagamento**.
3. Em **Forma de pagamento**, escolha **PIX**. A tela mostra o aviso: "Preencha seus dados e clique em **Efetuar pagamento**. O código PIX será gerado automaticamente."
4. Toque em **Efetuar pagamento**. A tela mostra o QR Code (imagem "QR Code PIX"), o código copia e cola e o botão **Copiar código PIX**.
5. No banco, siga os 3 passos exibidos na tela:
   1. "Abra o app do seu banco"
   2. "Escolha Pix copia e cola ou QR Code"
   3. "Confirme — esta tela atualiza sozinha"
6. Se usar copia e cola, toque em **Copiar código PIX**. O botão muda para "Código copiado!" por alguns segundos.
7. Pague no banco e **mantenha a página aberta**. Aparece "Aguardando pagamento…" até o banco confirmar. Ao confirmar, a tela muda sozinha para a tela de sucesso (ver `tela-sucesso-oferta`).

## Resultado/estados

| O que aparece                                              | Significado                                                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| "Aguardando pagamento…" (com ícone girando)                | PIX gerado, esperando o pagamento ser confirmado. Não feche a página.                                        |
| "Expira em mm:ss"                                          | Contagem regressiva até o código vencer (mostra horas na frente quando falta mais de 1 hora).                |
| "Válido até ..."                                           | A data de validade veio em formato que a tela não conseguiu transformar em contagem; mostra o texto da data. |
| Tela verde "Pagamento aprovado" + "R$ X pagos com sucesso" | Pagamento confirmado.                                                                                        |

Após gerar o PIX, o valor fica fechado: os order bumps (itens extras) e o campo de cupom ficam bloqueados, e a forma de pagamento não pode mais ser trocada na mesma tela.

## Regras e limites

- **Prazo do PIX:** o backend pede ao gateway um PIX com validade de cerca de 24 horas a partir da geração (a tela mostra a contagem real devolvida pelo gateway). Veja "Lacunas/incertezas".
- **Valor:** é o preço da oferta mais order bumps marcados, menos cupom. O PIX não tem juros. O valor exato aparece no QR/aplicativo do banco; pague sempre o valor do código gerado.
- **Confirmação automática:** a tela recebe a confirmação em tempo real (SSE). Se a conexão cair, ela tenta de novo (espera de 1,5 s até 8 s) e também consulta o status por conta própria. Não é necessário recarregar.
- **Dados obrigatórios (validação da tela):**
  - Nome com pelo menos 3 caracteres.
  - CPF com 11 dígitos ou CNPJ com 14 dígitos (a tela confere a quantidade de dígitos).
  - Celular com pelo menos 11 dígitos (DDD + 9 dígitos).
  - E-mail no formato `nome@dominio.com`.
- O botão fica bloqueado enquanto o preço está sendo calculado ou se houve erro no cálculo.
- Limite de tentativas: o servidor limita a 20 pedidos de cobrança por minuto por origem.
- PIX em oferta de **assinatura**: o primeiro PIX é gerado ao clicar em **Assinar**; ver `assinatura-contratacao` e `renovacao-assinatura`.

## Erros e mensagens comuns

| Mensagem exata                                                                            | Causa                                              | Solução                                                                  |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| "Não foi possível calcular o preço. Tente novamente." (botão "Tentar calcular novamente") | Falha ao consultar o preço da oferta.              | Tocar em "Tentar calcular novamente". Se persistir, recarregar a página. |
| "Esta oferta não aceita pagamento via PIX"                                                | O vendedor não habilitou PIX nesta oferta.         | Escolher outra forma de pagamento ou falar com o vendedor.               |
| "Limite de usos da oferta atingido"                                                       | A oferta tem limite de vendas e esgotou.           | Falar com o vendedor.                                                    |
| "Oferta não encontrada" / "Esta oferta não está disponível."                              | Oferta inativa, expirada ou código errado.         | Pedir um novo link ao vendedor.                                          |
| "Erro inesperado. Tente novamente."                                                       | Falha de rede ou erro no servidor.                 | Tentar novamente após alguns segundos.                                   |
| "Erro ao processar pagamento"                                                             | O servidor recusou sem detalhar.                   | Conferir os dados; tentar de novo; se repetir, chamar o suporte.         |
| "Não foi possível gerar o PIX agora. Tente novamente."                                    | (Assinatura) o servidor não devolveu o código PIX. | Tentar novamente.                                                        |

## Perguntas frequentes

**Pergunta:** Quanto tempo eu tenho para pagar o PIX?
**Resposta:** Perto de 24 horas, mas a contagem exibida na tela ("Expira em ...") é a que vale. Depois de vencido, o código não funciona mais e é preciso gerar outro.

**Pergunta:** O PIX expirou, o que eu faço?
**Resposta:** Volte ao link da oferta e refaça o pedido para gerar um novo código. Nunca pague um código vencido. Se o dinheiro chegou a sair da sua conta, ele volta pelo próprio banco; se não voltar, contate o suporte com o comprovante.

**Pergunta:** Paguei, mas a tela continua em "Aguardando pagamento…".
**Resposta:** Normalmente a confirmação é imediata, mas pode levar alguns instantes. Aguarde 1 a 2 minutos sem fechar a página. Se não mudar, confira se o valor e o código são os da tela e procure o e-mail de confirmação. Se o pagamento saiu da sua conta e nada chegou, acione o suporte com o comprovante.

**Pergunta:** Posso pagar o PIX de outro celular ou de outra conta bancária?
**Resposta:** Sim, qualquer conta pode pagar, desde que use o QR Code ou o copia e cola da tela. Informe no checkout os dados (CPF/e-mail) de quem vai receber o acesso.

**Pergunta:** Tem juros ou taxa para pagar no PIX?
**Resposta:** O PIX não tem parcelamento nem juros de parcela. O valor mostrado é o total.

**Pergunta:** Posso trocar para cartão depois de gerar o PIX?
**Resposta:** Não na mesma tela: depois de gerado, a forma de pagamento fica bloqueada. Recarregue o link para começar um novo pedido (o PIX anterior não será cobrado se você não pagar).

**Pergunta:** Fechei a página sem querer depois de pagar. Perdi a compra?
**Resposta:** Não. O pagamento é confirmado pelo banco independentemente da tela. O acesso é enviado ao e-mail informado.

## Quando escalar para humano

- Valor debitado e nenhum e-mail/acesso após pelo menos 30 minutos.
- PIX pago depois do vencimento (valor debitado sem compra confirmada).
- Pagamento em duplicidade do mesmo pedido.
- Erro repetido ao gerar o PIX com dados corretos.

## Lacunas/incertezas

- O código do backend envia ao gateway uma validade de 24 horas, mas o próprio código documenta como hipótese (não confirmada com a DOM) o fuso horário dessa data; a contagem pode diferir em até 3 horas do real. Sempre orientar o comprador a seguir a contagem exibida.
- Não há tela de "segunda via de PIX": para pagar de novo é preciso refazer o pedido.
- Texto exibido ao comprador quando o PIX vence na tela de oferta avulsa não foi encontrado no código (a renovação de assinatura tem texto próprio: "Este PIX expirou. Gere um novo para concluir o pagamento.").
