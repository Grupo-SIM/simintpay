---
id: renovacao-assinatura
titulo: Renovar ou reativar assinatura pelo link do e-mail (PIX)
persona: comprador
area: checkout / assinatura / renovação
palavras_chave:
  - renovar assinatura
  - link de renovação
  - e-mail renove sua assinatura vence
  - gerar pix para renovar
  - reativar assinatura
  - este link é inválido ou expirou
  - sua assinatura já está em dia
  - assinatura pausada
  - assinatura cancelada não pode renovar
  - lembrete de vencimento
  - este pix expirou gerar novo pix
fontes:
  - checkout/src/components/ofertas/OfferRenewal.tsx
  - checkout/src/lib/offer-renewal-model.ts
  - checkout/src/lib/offer-renewal-model.test.ts
  - backend/src/modules/offer/offer-renewal.service.ts
  - backend/src/modules/billing-core/renewal-reminder.service.ts
  - backend/src/modules/billing-core/renewal-reminder.cron.ts
  - backend/src/modules/billing-core/renewal-link.ts
  - backend/src/modules/billing-core/renewal-signature.ts
  - backend/src/infrastructure/email/email.service.ts
---

# Renovar ou reativar assinatura pelo link do e-mail

**Objetivo**
Orientar o comprador que recebeu um e-mail "Renove ... sua assinatura vence ..." sobre como pagar o novo ciclo por PIX, o que significam as mensagens de erro e o que fazer quando o link não funciona.

**Pré-requisitos**

- Ter recebido o e-mail de renovação (o link é pessoal e assinado).
- Assinatura que já foi paga ao menos uma vez e que não foi cancelada nem está pausada.

## Passo a passo

1. Você recebe um e-mail com o assunto **"Renove NOME DA OFERTA: sua assinatura vence em N dias"** (ou "vence amanhã" / "vence hoje"). O corpo diz: "Sua assinatura de ... vence, em DD/MM/AAAA. Para continuar com o acesso, pague a renovação de R$ X até essa data." e traz o botão **Renovar agora**.
2. Toque em **Renovar agora**. Abre a tela **"Renovar assinatura"** (ou **"Reativar assinatura"**, se o ciclo já passou do prazo e houve reativação). Aparecem o nome da oferta e a descrição. Nenhum PIX é criado ainda.
3. Toque em **Gerar PIX para renovar** (durante o envio mostra "Gerando PIX…").
4. A tela mostra o valor, o QR Code e o copia e cola ("Copiar código PIX"), com contagem "Expira em ...".
5. Pague no banco e mantenha a página aberta. Quando confirmado, aparece **"Pagamento confirmado"** e o título **"Assinatura renovada"** (ou **"Assinatura reativada"**) com o valor pago.

## Resultado/estados

- Se já existia um PIX em aberto: a tela mostra "Você já tem um PIX em aberto para esta assinatura." e reutiliza o mesmo código.
- Se o PIX vence com a tela aberta: "Este PIX expirou. Gere um novo para concluir o pagamento." com o botão **Gerar novo PIX**.
- Pagamento confirmado: assinatura renovada/reativada e período estendido.

## Regras e limites

- **Lembretes automáticos por e-mail:** são enviados às 9h (horário de Brasília) para assinaturas ativas ou em atraso que **não têm cartão guardado** (quem paga por PIX): 30, 7 e 1 dia antes do fim do período e no dia do vencimento. Um e-mail por data; não se repete.
- **Link seguro:** o link carrega o código da assinatura e uma assinatura criptográfica (`sig`). Alterar o link ou copiá-lo incompleto o invalida. A assinatura nunca é exibida na tela.
- **Clique de confirmação:** o PIX só é criado quando você toca em "Gerar PIX para renovar". Abrir o link (inclusive prévia de antivírus) não gera cobrança.
- **Cobrança do ciclo:** a renovação é do valor do ciclo congelado na assinatura; é feita somente por PIX.
- **Quando não dá para renovar:** assinatura **cancelada**, **pausada**, **nunca paga**, **concluída** (ciclos esgotados), ou oferta indisponível para renovação/reativação.
- **Período:** o novo período começa onde o anterior terminou; pagar com atraso não encurta nem estende o acesso contratado.
- **Cartão salvo:** se há cartão guardado utilizável, o ciclo é cobrado automaticamente e não depende do link.
- Limite: 20 requisições por minuto por origem.

## Erros e mensagens comuns

| Mensagem exata (título -> texto)                                                                                    | Causa                                                                                            | Solução                                                                                |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| "Link inválido" -> "Este link é inválido ou expirou. Peça um novo aviso ao suporte."                                | Link incompleto, adulterado ou com assinatura que não confere (o motivo exato nunca é revelado). | Abrir o link direto do e-mail (sem editar); se persistir, pedir novo aviso ao suporte. |
| "Tudo certo" -> "Sua assinatura já está em dia."                                                                    | Não há ciclo em aberto para pagar.                                                               | Nada a fazer.                                                                          |
| "Assinatura não encontrada"                                                                                         | Assinatura não localizada.                                                                       | Contatar o suporte.                                                                    |
| "Não foi possível renovar" -> "Esta assinatura foi cancelada e não pode ser renovada; contrate a oferta novamente." | Assinatura cancelada.                                                                            | Contratar a oferta de novo.                                                            |
| "Não foi possível renovar" -> "Esta assinatura está pausada; peça a retomada ao vendedor."                          | Assinatura pausada.                                                                              | Pedir retomada ao vendedor.                                                            |
| "Não foi possível renovar" -> "Esta assinatura nunca foi paga; contrate a oferta novamente."                        | Nenhum ciclo foi pago.                                                                           | Contratar a oferta.                                                                    |
| "Não foi possível renovar" -> "Esta assinatura foi concluída e não pode ser renovada."                              | Ciclos esgotados.                                                                                | Contratar nova oferta.                                                                 |
| "Não foi possível renovar" -> "Sua cobrança está em processamento; aguarde a confirmação do pagamento."             | Há pagamento em análise.                                                                         | Aguardar a confirmação.                                                                |
| "Não foi possível renovar" -> "Dados do comprador incompletos; fale com o suporte."                                 | Faltam dados da assinatura.                                                                      | Contatar o suporte.                                                                    |
| "Não foi possível gerar o PIX" -> "Erro ao gerar o PIX de renovação. Tente novamente."                              | Falha temporária.                                                                                | Tentar novamente (o botão permanece disponível).                                       |
| "Oferta não encontrada" -> "Esta oferta não está disponível."                                                       | Oferta removida.                                                                                 | Contatar o vendedor.                                                                   |

## Perguntas frequentes

**Pergunta:** Recebi um e-mail pedindo para renovar. É confiável?
**Resposta:** O e-mail da SimIntPay vem com o assunto "Renove ...: sua assinatura vence ..." e o botão "Renovar agora". O link abre o checkout da SimIntPay, onde você só confirma o PIX do valor da sua assinatura. Em caso de dúvida, acesse o produto pelo site do vendedor e peça novo aviso ao suporte.

**Pergunta:** O link dá "Link inválido". E agora?
**Resposta:** Abra o link diretamente do e-mail, sem copiar parcialmente. Se continuar, peça um novo aviso ao suporte (a mensagem não detalha o motivo por segurança).

**Pergunta:** Já paguei, mas continuo recebendo e-mails.
**Resposta:** O rodapé do e-mail diz: "Se você já realizou a renovação, desconsidere este e-mail." Os avisos podem ter sido programados antes do pagamento.

**Pergunta:** O PIX da renovação expirou.
**Resposta:** Toque em "Gerar novo PIX" na própria tela, ou reabra o link do e-mail.

**Pergunta:** Quero renovar por cartão.
**Resposta:** Pela tela de renovação só há PIX. Para cobrança automática no cartão é preciso ter contratado a oferta com essa opção (ver `assinatura-contratacao`).

**Pergunta:** Minha assinatura venceu e perdi o acesso, dá para reativar?
**Resposta:** Se a assinatura não foi cancelada, o mesmo link pode oferecer "Reativar assinatura" e gerar o PIX. Se estiver cancelada, é necessário contratar de novo.

## Quando escalar para humano

- Link recebido por e-mail legítimo que sempre retorna "Link inválido".
- PIX de renovação pago e assinatura não renovada.
- Assinatura "pausada" ou "cancelada" que o comprador diz não ter solicitado.

## Lacunas/incertezas

- Os lembretes só são enviados a assinaturas **sem cartão ativo**; o aviso a quem tem cartão e teve cobrança recusada não está implementado de forma real (apenas log).
- Não há no código lido texto de e-mail sobre PIX de renovação expirado, apenas a tela.
