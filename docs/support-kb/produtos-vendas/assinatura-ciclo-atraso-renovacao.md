---
id: assinatura-ciclo-atraso-renovacao
titulo: Como funciona a cobrança de cada ciclo, atraso, carência e renovação por PIX
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    renovação,
    renovar assinatura,
    cobrança automática,
    cartão recusado,
    retentativa,
    assinatura em atraso,
    carência,
    suspensa,
    link de renovação,
    PIX a cada ciclo,
    lembrete de renovação,
    ciclo,
    período,
    quando cobra,
    assinatura expirou,
    reativar,
  ]
fontes:
  - backend/src/modules/billing-core/cycle-policy.ts
  - backend/src/modules/billing-core/effective-renewal-mode.ts
  - backend/src/modules/billing-core/renewal-reminder.service.ts
  - backend/src/modules/billing-core/billing-cycle.service.ts
  - backend/src/modules/offer/offer-renewal.service.ts
  - backend/src/modules/offer/offer-subscribe.service.ts
  - docs/central-sales-api.md
---

# Como funciona a cobrança de cada ciclo, atraso, carência e renovação

**Objetivo**: explicar ao vendedor (e ao assinante) o que acontece em cada ciclo de uma assinatura de oferta.

## Pré-requisitos

- Oferta recorrente (ver `oferta-criar-assinatura-recorrente`).

## Passo a passo (como o ciclo roda)

1. **Primeira compra**: o período começa quando o comprador efetivamente paga. (Com **Dias de teste grátis**, o cartão é guardado e a primeira cobrança sai no fim do teste.)
2. **Cobrança automática (cartão)**: no fim do período o sistema cobra o cartão guardado.
3. **PIX a cada ciclo**: o comprador recebe lembretes por e-mail com link para pagar o próximo ciclo.
4. **Pagou**: o novo período começa onde o anterior terminou (atraso não encurta nem estende o acesso contratado). Se atingiu o **Número de cobranças**, a assinatura fica **Encerrada**.
5. **Falhou** (cartão recusado): a assinatura fica **Em atraso**; nova tentativa a cada **Dias entre retentativas** (padrão 3 dias), dentro da **Dias de carência** (padrão 7 dias, contada do primeiro atraso). Se a próxima tentativa passaria do fim da carência, a assinatura fica **Suspensa**.
6. **Renovação/reativação por PIX**: o comprador abre o link de renovação (assinado, sem login) e paga por PIX ou com o cartão guardado; assinatura suspensa/encerrada pode ser reaberta por uma cobrança de reativação.

## Resultado/estados

- Estados do contrato: **Ativa**, **Em atraso**, **Suspensa**, **Encerrada**, **Cancelada**, **Pausada**.
- Lembretes de renovação por e-mail (só para quem paga o próximo ciclo por conta própria, sem cartão ativo): 30, 7 e 1 dia antes do fim do período e no dia do vencimento.
- Modo efetivo: oferta "Automática no cartão" só cobra automático se houver cartão utilizável (ativo e não vencido) e adquirente capaz; senão o comprador paga manualmente (PIX), e depois da carência o contrato é suspenso.

## Regras e limites

- Padrões: retentativa 3 dias, carência 7 dias (usados quando o vendedor não preenche).
- Nenhuma cobrança automática é tentada em cartão vencido.
- Recusa do cartão em contrato que **tem** cartão continua no ciclo de retentativa/atraso/suspensão.
- Eventos para integrações: `subscription_activated`, `subscription_renewed` e `subscription_expired` saem no webhook de vendas (ver `webhooks-notificacoes-venda`). A expiração só é avisada quando o acesso acaba, não no ato do cancelamento.
- Cupom só vale no primeiro ciclo.
- Afiliado: a comissão nas renovações depende da opção "Comissão nas renovações" (ver `afiliados-configurar-oferta-plataforma`).

## Erros e mensagens comuns

- "Link de renovação inválido ou expirado" -> o link assinado não confere ou venceu; o comprador deve usar o link do e-mail mais recente.
- "Assinatura não encontrada".
- "Há um pagamento no cartão em processamento; aguarde a confirmação." (409)
- "O adquirente desta oferta não suporta PIX para renovação".
- "Token do gateway não configurado" -> problema de configuração (escalar).
- "Já existe uma assinatura encerrada para este e-mail nesta oferta; fale com o suporte para reativá-la" (comprador tentando assinar de novo).

## Perguntas frequentes

**Por que a assinatura do meu cliente está "Em atraso"?** O cartão foi recusado na cobrança do ciclo. O sistema tenta de novo a cada alguns dias até acabar a carência.

**Quanto tempo ele tem para regularizar?** Por padrão 7 dias de carência (configurável em **Dias de carência**), com tentativas a cada 3 dias (**Dias entre retentativas**).

**Meu cliente paga por PIX; ele recebe aviso?** Sim, e-mails 30, 7, 1 dia antes e no dia do vencimento, com link para renovar.

**A assinatura foi suspensa. Como reativar?** O comprador pode pagar pelo link de renovação/reativação; se aparecer mensagem de assinatura encerrada, o suporte precisa reativar.

**Atrasar o pagamento estende meu acesso?** Não; o próximo período segue do fim do anterior.

**O cartão do cliente venceu.** Cartão vencido não é cobrado; ele cai em pagamento manual (PIX).

## Quando escalar para humano

- Cobrança duplicada ou fora de ciclo.
- Reativação de assinatura encerrada.
- Cliente que pagou a renovação e continua suspenso.

## Lacunas/incertezas

- Os intervalos exatos de execução do agendador de cobranças não foram verificados neste fluxo.
