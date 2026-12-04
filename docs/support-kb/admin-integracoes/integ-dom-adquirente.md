---
id: integ-dom-adquirente
titulo: DOM (adquirente) - credencial, sincronização de taxas, conciliação e webhooks
persona: atendente-admin
visibilidade: interno
area: integracoes/adquirente
palavras_chave:
  [
    DOM,
    adquirente,
    DOM_TOKEN,
    sincronização de taxas,
    AcquirerFeeSchedule,
    MDR,
    juros,
    piso de custo,
    polling,
    conciliação,
    reconcile,
    cashback,
    webhook DOM,
    PENDING,
    estorno,
  ]
fontes:
  - docs/business-rules.md
  - docs/webhook-queues.md
  - DOM_SYNC_SETUP.md
  - backend/src/modules/unified-platform/payments/dom-checkout.acquirer.ts
  - backend/src/modules/unified-platform/payments/dom-rejection.ts
---

# DOM (adquirente)

**Objetivo**
Entender, em linguagem de suporte, como a DOM é usada, como suas taxas entram nos custos e como pagamentos pendentes são conferidos.

**Pré-requisitos**

- Visão interna: dados de custo da adquirente **não** são mostrados a clientes.

## Passo a passo

1. **Credencial**: existe uma única conta DOM; todas as plataformas cobram com o `DOM_TOKEN` do ambiente do backend. Sem ele, o erro de configuração é explícito.
2. **Taxas**: a negociação DOM é sincronizada (crédito online 1-12x, Pix online, boleto, e Pix/débito/crédito físico 1-12x no POS). A negociação inteira é validada antes de gravar; blocos físicos ausentes, parcelas incompletas ou taxas inconsistentes impedem atualização parcial.
3. **Custo**: vem da tabela sincronizada `AcquirerFeeSchedule`. O piso por método/canal/parcela é o maior `ratePpm + interestPpm` de uma mesma adquirente (ex.: MDR 3,99% + juros 4,31% = 8,30%).
4. **Pagamentos pendentes**: a SimIntPay confere a DOM ao iniciar e a cada 5 segundos para pagamentos pendentes criados nos últimos 30 minutos; Sim Delivery confere PIX e cartão pendentes a cada 5 segundos, sem corte de 30 minutos nas consultas direcionadas.
5. **Webhooks da DOM**: entram por fila durável (RabbitMQ); falhas são repetidas até três vezes e retidas em `<queue>.failed`. `/pagatg/webhook` e `/pagatg/webhook/dom` validam o JWT HS256 do campo `signature` com `DOM_TOKEN`.
6. **Cashback DOM**: ver `admin-taxas-politica-financeira`.
7. **Estorno**: ver `admin-estornos`.

## Resultado/estados

- A venda só é anunciada como concluída após liquidação local (webhook/reconciliação), nunca só pela resposta do gateway.
- Sincronização ignora status desconhecidos e valores inválidos; pagamento concluído não regride.
- Débito online usa o contrato `debit_physical` da DOM (não expõe contrato online).
- A DOM não expõe endpoint para ler/alterar o cashback da conta.

## Regras e limites

- Sem linha sincronizada, o custo é zero (nunca presumido).
- Sincronização mantém histórico e não recalcula transações anteriores.
- `DOM_SYNC_SETUP.md` descreve um processo antigo (cron por minuto, scripts de mapeamento com fallbacks por e-mail); o setup DOM antigo e os scripts estão **desativados** segundo as regras de negócio; não orientar clientes por esse arquivo.
- Atendente não executa sincronizações nem reconciliações manuais; são rotas administrativas/engenharia.

## Erros e mensagens comuns

- "Webhook não configurado" / 401 "Assinatura inválida" -> segredo/assinatura; ver `integ-webhooks-canonicos`.
- Pagamento aprovado na DOM e `PENDING` na SimIntPay -> aguardar polling/webhook; persistindo, escalar.
- `ACQUIRER_OPERATION_UNSUPPORTED` / `PLATFORM_CAPABILITY_UNAVAILABLE` -> operação DOM em plataforma de outra adquirente.
- Erro de configuração por `DOM_TOKEN` ausente -> engenharia.
- Recusa do emissor/antifraude em cartão: ver mensagem de rejeição retornada ao comprador (mapeada em `dom-rejection`).

## Perguntas frequentes

1. **Por que a taxa mudou?** Pode ter sido nova negociação sincronizada; vale só para novas cobranças.
2. **O cliente vê taxa da DOM?** Não; vê custos e juros SimIntPay.
3. **PIX pago e não creditou.** Normalmente segundos; checar status da transação; escalar se passar de alguns minutos.
4. **Outras adquirentes?** Frendz existe só para PIX em plataformas genéricas; cartão Frendz retorna 422.
5. **O que é POS/maquineta?** Canal físico; é classificação de origem, não plataforma.

## Quando escalar

- Webhooks na fila de falhas, tabela de custos desatualizada, `DOM_TOKEN` inválido, divergências entre DOM e ledger: engenharia.

## Lacunas/incertezas

- Prazos exatos de liquidação da DOM não constam nas fontes.
