---
id: assinatura-contratacao
titulo: Contratar uma assinatura (cartão com cobrança automática, PIX e teste grátis)
persona: comprador
area: checkout / assinatura
palavras_chave:
  - como assinar
  - assinatura recorrente
  - cobrança automática no cartão
  - teste grátis
  - começar teste grátis
  - quando será a próxima cobrança
  - autorizo a cobrança automática
  - como cancelar assinatura
  - assinatura mensal anual
  - você já tem esta assinatura
  - assinatura encerrada ou suspensa
  - cartão vencido assinatura
fontes:
  - checkout/src/lib/offer-subscribe-model.ts
  - checkout/src/lib/offer-subscribe-model.test.ts
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - backend/src/modules/offer/offer-subscribe.service.ts
  - backend/src/modules/billing-core/cycle-policy.ts
  - backend/src/modules/billing-core/effective-renewal-mode.ts
  - backend/src/modules/billing-core/billing-cycle.service.ts
  - backend/src/modules/billing-core/buyer-notifier.ts
  - docs/business-rules.md
---

# Contratar uma assinatura

**Objetivo**
Explicar como o comprador assina uma oferta recorrente: formas de pagamento, cobrança automática, teste grátis, o que acontece nas próximas cobranças e o que a SimIntPay faz (e não faz) sobre cancelamento.

**Pré-requisitos**

- Link de uma oferta de assinatura (mensal, anual, etc.) enviado pelo vendedor.
- Para cobrança automática: cartão de crédito válido. Para pagar por PIX: app de banco.

## Passo a passo

1. Abra o link. O resumo mostra a frequência: **Diário**, **Semanal**, **Mensal**, **Anual** ou, para intervalos diferentes, **"Recorrente, a cada 3 meses"** (o número varia).
2. Preencha **Nome completo**, **CPF / CNPJ**, **Celular** e **E-mail**.
3. Em **Forma de pagamento**, escolha:
   - **Cartão de crédito** (somente em ofertas com cobrança automática): a tela explica "R$ X a cada mês, cobrado automaticamente no cartão."
   - **PIX**: a tela explica "R$ X a cada mês. Você receberá um aviso e pagará o PIX a cada ciclo."
4. **Cartão:** preencha Número, Mês, Ano, CVV e Nome do titular (em assinatura o CPF do titular **não** é pedido: usa-se o CPF do comprador). Marque a caixa **"Autorizo a cobrança automática"**, com o texto: "Autorizo a cobrança automática de R$ X a cada mês no meu cartão, até eu cancelar." O botão só habilita após marcar.
5. **Teste grátis:** se a oferta tem teste, aparece "Teste grátis de N dias. Nenhuma cobrança hoje: a primeira será em DD/MM/AAAA." O botão é **Começar teste grátis** e o total do dia é R$ 0,00 (a linha "Após N dias" mostra o valor que será cobrado depois).
6. Toque em **Assinar** (ou **Começar teste grátis**).
7. **PIX:** a tela gera o PIX do primeiro ciclo (QR Code + copia e cola) e aguarda o pagamento ("Aguardando pagamento…").
8. Ao concluir, aparece a tela de sucesso com **"Assinatura confirmada"** (ou **"Teste grátis ativado"**), o valor, a frequência e a linha **"Próxima cobrança"** (cartão) ou **"Próximo aviso"** (PIX) com a data.

## Resultado/estados

- Assinatura ativa: acesso liberado pelo e-mail/botão "Acessar meu conteúdo".
- "Você já tem esta assinatura": o e-mail/CPF já possui assinatura ativa nesta oferta; nada foi cobrado de novo.
- Teste grátis ativado: o cartão fica guardado e a primeira cobrança ocorre ao fim do teste, com o mesmo valor dos ciclos seguintes.
- Pagamento em análise: "Seu pagamento ainda está sendo processado. Aguarde a confirmação por e-mail antes de tentar novamente."

## Regras e limites

- **Cobrança automática (AUTO_CHARGE):** o cartão é tokenizado no navegador; só o token e metadados (últimos 4 dígitos, validade, nome) vão ao servidor. O cartão guardado é usado nas renovações até a assinatura acabar ou ser cancelada.
- **Pagamento manual (MANUAL_PAY):** somente PIX; a cada ciclo o comprador recebe um aviso por e-mail com link para pagar (ver `renovacao-assinatura`).
- **Teste grátis:** exige cartão (PIX não inicia teste). Cupom não vale com teste.
- **Sem boleto:** assinatura não aceita boleto.
- **Cupom:** vale só no primeiro ciclo (ver `cupom-voucher`).
- **Validade do cartão:** o mês/ano precisa ser igual ou posterior ao mês atual.
- **Cartão guardado vencido** deixa de ser cobrado; o ciclo passa a ser pago pelo comprador via PIX (link de renovação).
- **Falha na cobrança:** após uma tentativa que falha, o sistema tenta de novo depois de alguns dias (padrão 3 dias entre tentativas) durante uma carência (padrão 7 dias). Esgotada a carência, a assinatura é **suspensa**. Prazos podem ser configurados pelo vendedor.
- **Ciclos limitados:** a oferta pode ter número fixo de ciclos; após o último pago a assinatura é encerrada.
- **Cancelar:** o checkout **não** tem botão de "cancelar assinatura" para o comprador. O cancelamento/pausa é gerenciado pelo vendedor (painel) — o comprador deve pedir a ele (ver `faq-comprador-suporte`).
- Limite de requisições: 20 por minuto por origem.

## Erros e mensagens comuns

| Mensagem exata                                                                                           | Causa                                                                | Solução                                     |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------- |
| "Validade do cartão inválida ou vencida."                                                                | Cartão vencido ou MM/AA inválidos.                                   | Usar outro cartão ou corrigir a validade.   |
| "Pagamento recusado. Confira os dados ou use outro cartão."                                              | Banco recusou a primeira cobrança/guarda do cartão.                  | Conferir dados, tentar outro cartão ou PIX. |
| "Seu pagamento ainda está sendo processado. Aguarde a confirmação por e-mail antes de tentar novamente." | Cobrança em análise.                                                 | Não repetir; aguardar o e-mail.             |
| "Esta oferta não está mais disponível." (título "Não foi possível concluir")                             | Oferta inativa/removida.                                             | Falar com o vendedor.                       |
| "Você já tem uma assinatura encerrada ou suspensa nesta oferta. Entre em contato com o suporte."         | Já existe assinatura anterior encerrada/suspensa com o mesmo e-mail. | Contatar o suporte/vendedor para reativar.  |
| "Confira os dados informados e tente novamente."                                                         | Dados inválidos (resposta 400 sem detalhe).                          | Revisar dados.                              |
| "Erro ao processar a assinatura. Tente novamente."                                                       | Erro genérico do servidor.                                           | Tentar novamente.                           |
| "Limite de usos da oferta atingido"                                                                      | Oferta esgotada.                                                     | Falar com o vendedor.                       |
| "Ofertas recorrentes não aceitam boleto; use cartão (cobrança automática) ou PIX (renovação por link)"   | Tentativa de boleto.                                                 | Escolher cartão ou PIX.                     |
| "Cupom não vale para ofertas com período de teste"                                                       | Cupom em oferta com teste.                                           | Remover o cupom.                            |
| "Não foi possível gerar o PIX agora. Tente novamente."                                                   | Falha ao gerar o PIX do primeiro ciclo.                              | Tentar novamente.                           |

## Perguntas frequentes

**Pergunta:** Como funciona a cobrança automática?
**Resposta:** Ao marcar "Autorizo a cobrança automática" e assinar, o valor é cobrado no cartão a cada ciclo (ex.: todo mês) até a assinatura ser cancelada. A tela mostra a data da "Próxima cobrança".

**Pergunta:** Quando serei cobrado no teste grátis?
**Resposta:** Nada é cobrado no dia. A primeira cobrança ocorre ao fim dos dias de teste, na data informada na tela ("a primeira será em DD/MM/AAAA").

**Pergunta:** Como cancelo minha assinatura?
**Resposta:** O checkout não tem cancelamento pelo comprador. Peça o cancelamento ao vendedor do produto, que gerencia a assinatura no painel dele. Se não houver resposta, acione o suporte da SimIntPay com seu e-mail e a oferta. Cancelar a assinatura interrompe cobranças futuras; não devolve automaticamente ciclos já pagos.

**Pergunta:** Posso assinar pagando por PIX?
**Resposta:** Sim, se a oferta aceitar PIX (e não for teste grátis). A cada ciclo você receberá um e-mail com link para pagar o novo PIX.

**Pergunta:** Meu cartão venceu, perco a assinatura?
**Resposta:** O cartão vencido não é cobrado; o ciclo passa a ser pago via PIX pelo link que será enviado. Se nada for pago após a carência, a assinatura pode ser suspensa.

**Pergunta:** Apareceu "Você já tem esta assinatura".
**Resposta:** Seu e-mail/CPF já tem assinatura ativa nesta oferta e nada foi cobrado de novo. Acesse pelo e-mail recebido.

**Pergunta:** Por que não me pedem o CPF do titular do cartão?
**Resposta:** Em assinatura, o sistema usa o CPF/CNPJ do comprador informado nos dados pessoais.

## Quando escalar para humano

- Cobrança recorrente indevida após pedido de cancelamento ao vendedor.
- "Assinatura encerrada ou suspensa" e o comprador quer reativar.
- Teste grátis cobrado antes do prazo.
- Pagamento em duplicidade no mesmo ciclo.

## Lacunas/incertezas

- O aviso ao comprador para ciclos com cobrança automática falha/atrasada não tem entrega real implementada: o `BuyerNotifier` padrão só registra em log (o código diz "implementação real (e-mail/WhatsApp) virá depois"). Avisos por e-mail confirmados no código: lembretes de renovação para quem paga por PIX (ver `renovacao-assinatura`).
- Não há fluxo de cancelamento pelo comprador no checkout; o procedimento de cancelamento do vendedor está fora do escopo comprador.
- Reembolso de ciclos pagos depende do vendedor.
