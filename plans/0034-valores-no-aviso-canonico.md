# 0034 — Valores do pagamento no aviso canônico

Status: plano inicial, a expandir por quem o executar. Nada implementado.

## Contexto

Ao confirmar um pagamento, o consumidor (sim-delivery) consulta `getPaymentStatus` só para saber a parte do coprodutor
e a taxa do vendedor congeladas no lançamento, porque o aviso canônico (`payment.updated` em
`backend/src/modules/integrations/canonical-merchant-events.worker.ts`) traz só ids, status e data. A decisão do usuário
(2026-12-30, plano 0022 do sim-delivery, itens 30 e 48) foi que o sim-delivery remova o webhook legado e receba esses
valores no aviso canônico; enquanto não chegam, o pagamento fica pendente e a reconciliação tenta de novo.

## Etapas

- [ ] Expandir: confirmar quais campos o consumidor precisa (`coproductionCents`, `sellerFeeCents` e os do
      `SimpayChargeAmounts`) e se há outros consumidores do aviso.
- [ ] Incluí-los no payload de `payment.updated` (só para status aprovados, com os mesmos valores de `getPaymentStatus`),
      aditivo; consumidores antigos ignoram campos novos.
- [ ] Atualizar testes do worker e a documentação do aviso canônico.
