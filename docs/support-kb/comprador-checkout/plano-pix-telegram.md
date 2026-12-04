---
id: plano-pix-telegram
titulo: Plano PIX com acesso a grupo do Telegram (convite, sufixo e vencimento)
persona: comprador
area: checkout / plano PIX / acesso
palavras_chave:
  - plano pix
  - acessar grupo no telegram
  - link do telegram não apareceu
  - gerando link de acesso
  - verifique seu e-mail para obter o link de acesso
  - plano vence
  - lembrete seu plano vence em
  - plano expirou
  - renovar plano pix
  - plano mensal trimestral semestral anual
  - código PX
fontes:
  - checkout/src/components/ofertas/use-pix-plan-invite.ts
  - checkout/src/lib/pix-invite-api.ts
  - checkout/src/lib/pix-invite-api.test.ts
  - checkout/src/hooks/usePixPlanSuffix.ts
  - checkout/src/lib/text-utils.ts
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/lib/legacy-offer-redirect.ts
  - docs/guides/pix-plan-pagatg.md
  - backend/src/modules/offer-access/offer-access-reminder.service.ts
  - backend/src/infrastructure/email/email.service.ts
---

# Plano PIX com acesso a grupo do Telegram

**Objetivo**
Explicar como funciona a compra de um "plano PIX" (créditos de dias de acesso, normalmente a um grupo/canal do Telegram), onde o comprador recebe o link de convite e como ficam os avisos de vencimento.

**Pré-requisitos**

- Link de checkout de um plano PIX (código que começa com `PX-`, ou um código de plano de parceiro).
- Pagar via PIX.
- **Usar no checkout o mesmo e-mail** que está (ou será) vinculado à sua conta/assinatura do grupo/canal.

## Passo a passo

1. Abra o link do plano. Links antigos (`?code=PX-...`, `?data=...`) são redirecionados automaticamente para o checkout atual com `?oferta=...` (ver `pre-preenchimento-e-links`).
2. Preencha **Nome completo**, **CPF / CNPJ**, **Celular** e **E-mail** (use o e-mail correto do grupo).
3. Em **Forma de pagamento**, escolha **PIX** e toque em **Efetuar pagamento**.
4. Pague o PIX (ver `pagamento-pix-oferta`).
5. Quando o pagamento confirma, aparece "R$ X pagos com sucesso" e o botão **Acessar grupo no Telegram**. Enquanto o link é preparado, a tela mostra **"Gerando link de acesso…"**.
6. Se, após as tentativas, o link não aparecer, a tela mostra: **"Verifique seu e-mail para obter o link de acesso."**

## Resultado/estados

- Link pronto: botão "Acessar grupo no Telegram" abre o convite em nova aba.
- Link não gerado a tempo: a tela orienta a olhar o e-mail. O acesso fica creditado mesmo assim; o link também chega por e-mail/bot.

## Regras e limites

- **Como o link é buscado:** depois do pagamento, a tela consulta o servidor do grupo (PagaTG) com o **código do plano** e o **e-mail digitado**. Tenta até 8 vezes, com esperas de 1, 1, 2, 3, 5, 5, 5 e 5 segundos (cerca de 27 s no total), porque o registro da compra leva um instante para ser gravado. Se o e-mail digitado for diferente do cadastrado no grupo, o link não é encontrado.
- **Sufixo "pagatg" e etiquetas internas:** o nome do plano pode carregar um sufixo técnico " pagatg" e etiquetas internas como `[TENANT:...]`, `[CPF_DONO:...]`, `[NOME_DONO:...]`, `[CPF:...]` e `[ORIGEM:...]`. A tela remove essas etiquetas, o sufixo, a palavra "pagatg" (e "ebook") e qualquer sequência que pareça um CPF antes de exibir o nome e a descrição. O comprador não deve ver esses textos; se ver, é erro de cadastro do vendedor.
- **Planos:** os tipos de plano são mensal, trimestral, semestral e anual; cada pagamento credita dias de acesso (ex.: mensal = período do plano).
- **Avisos de vencimento por e-mail:** para quem tem créditos de dias prestes a acabar, são enviados lembretes 3, 2 e 1 dia antes e no dia do vencimento. Assuntos: **"Lembrete: Seu plano NOME vence em N dias"** (ou "1 dia") e **"Atenção: Seu plano NOME expirou"**. O e-mail traz a data e hora (horário de Brasília) e o botão **Renovar Plano** (quando há link de renovação). Rodapé: "Se você já realizou a renovação, desconsidere este e-mail."
- **Renovação:** é um novo pagamento (por PIX) no link do plano; os dias novos são somados ao acesso.
- A liberação e remoção de acesso ao grupo é feita pelo sistema do grupo (PagaTG/bot); a SimIntPay credita e avisa o PagaTG. Se a notificação ao PagaTG falhar, o crédito é mantido.

## Erros e mensagens comuns

| Mensagem exata                                               | Causa                                      | Solução                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| "Gerando link de acesso…"                                    | Convite ainda sendo localizado.            | Aguardar alguns segundos.                                                                                   |
| "Verifique seu e-mail para obter o link de acesso."          | O link não foi achado nas tentativas.      | Conferir e-mail (inclusive spam). Se o e-mail digitado estava errado, contatar o suporte com o comprovante. |
| "Oferta não encontrada" / "Esta oferta não está disponível." | Código de plano inválido ou plano inativo. | Pedir link novo ao vendedor.                                                                                |

## Perguntas frequentes

**Pergunta:** Paguei o plano mas o link do Telegram não apareceu.
**Resposta:** Aguarde "Gerando link de acesso…" por alguns segundos. Se aparecer "Verifique seu e-mail...", olhe seu e-mail (e spam). Confirme que usou o e-mail correto. Se continuar sem acesso, contate o suporte com o comprovante e o e-mail usado.

**Pergunta:** Qual e-mail devo usar no checkout?
**Resposta:** O mesmo e-mail vinculado à sua conta/assinatura do grupo ou canal. É por ele que o sistema encontra o seu convite.

**Pergunta:** Meu plano está para vencer. Como renovo?
**Resposta:** Use o botão "Renovar Plano" do e-mail de lembrete ou o mesmo link do plano e pague outro PIX. Os dias novos são somados.

**Pergunta:** Meu plano expirou, perco o acesso ao grupo?
**Resposta:** O acesso é controlado pelo sistema do grupo conforme o vencimento. Renove para recuperar. Se houver dias restantes pausados, o vendedor/sistema pode reativar.

**Pergunta:** Por que o nome do plano aparece diferente do que comprei?
**Resposta:** A tela esconde etiquetas internas do nome; o nome original é o que o vendedor cadastrou.

**Pergunta:** Posso pagar o plano em cartão?
**Resposta:** O plano PIX é feito para pagamento por PIX; as formas disponíveis aparecem na tela da oferta.

## Quando escalar para humano

- Pagamento confirmado e sem link/acesso após conferir o e-mail.
- Acesso ao grupo removido com plano ainda dentro do prazo.
- Dias creditados diferentes do plano contratado.

## Lacunas/incertezas

- O funcionamento do bot/grupo (PagaTG) é externo a este repositório; a remoção do usuário e a entrega do convite dependem dele.
- Não está detalhado no código do checkout se o plano PIX aceita outras formas além de PIX: a tela lista apenas os meios habilitados na oferta.
- Não foi possível confirmar o texto do e-mail que entrega o link do Telegram (é enviado pelo sistema do grupo).
