# Plano PIX do PAGATG sobre ofertas: estado e runbook

Atualizado em 2026-12-04. Complementa os planos [0023](../../plans/done/0023-migracao-completa-para-ofertas.md) e [0025](../../plans/done/0025-retirada-legado-ofertas-webhooks.md).

## Estado verificado

- O legado do plano PIX (`pix-plan.service.ts`, `PixCreditPlan`, `PixPlanOrder`, `CustomerPlanAccess`, `ExpirationReminderCron`) **não existe mais no código**. O adaptador de oferta (`backend/src/modules/offer-access/`) é o único dono dos caminhos `/payments/pix-plan*`, `/payments/plan-access*`, `/public/pix-plan-access`, `/public/purchase/:id`, `/bot/pix-plan*`. A flag `OFFER_PIXPLAN_COMPAT` foi removida: o módulo, o `OfferAccessCron` e as rotas ficam sempre ligados. Não há segundo cron para proteger; o `OfferAccessCron` usa advisory lock por nome (`expire`, `remind`), então só uma réplica executa por vez.
- Banco real (consulta somente leitura em 2026-12-04): `PixCreditPlan`, `PixPlanOrder`, `CustomerPlanAccess`, `PixPlanLinkCode` e `PaymentLink` **não existem**; `Offer` 33, `OfferAccess` 9, `OfferAccessEvent` 9, `OfferCodeAlias` 0. A migração de dados já foi feita pelo dono. Por isso **não há script de migração de dados a escrever**: não existe tabela de origem para ler.
- O contrato que o `api-pagatg` consome (`apiDom.service.ts`: `POST/GET/DELETE /payments/pix-plan`, `GET /payments/plan-access?document=`, `GET /payments/pix-plan/link-code-details/:code/checkout`, mais os webhooks que o simintpay chama no PAGATG) está coberto por `backend/tests/offer-access-rest-contract.integration.test.ts` (formas de resposta, códigos `PX-`, posse, exclusão com histórico, decremento) e por `backend/tests/offer-access.integration.test.ts` (crédito idempotente, pausa e retomada, notificação ao PAGATG, lembretes).

## Contrato resumido

| Do PAGATG para o simintpay                                | Resposta                                                                                                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /payments/pix-plan`                                 | linha do plano (`id`, `userId`, `type` MONTHLY/TRIMESTRAL/SEMESTRAL/ANUAL, `price` em reais, `status`, `webhookUrl`, `redirectUrl`) mais `linkCode` `PX-...` |
| `GET /payments/pix-plan/link-code-details/:code/checkout` | `{ id, code, pixCreditPlanId, plan: { value, frequencyType, paymentMethods: ['pix'], ... }, token: null }`                                                   |
| `GET /payments/plan-access?document=`                     | `{ isActive, expiresAt, remainingDays, totalDaysCredited }`                                                                                                  |
| `POST /payments/plan-access/decrement-all`                | `{ processed, expired, updated, errors, details[] }`                                                                                                         |

| Do simintpay para o PAGATG                                                   | Quando                                           |
| ---------------------------------------------------------------------------- | ------------------------------------------------ |
| `POST {PAGATG.BACKEND_URL}/webhook/pix-credit` com `x-pagatg-internal-token` | crédito, expiração e mudança de estado do acesso |
| `POST {PAGATG.BACKEND_URL}/webhook/signature`                                | pausa e retomada de contrato de oferta           |

Falha de notificação nunca desfaz o crédito (testado).

## Runbook de operação (tudo do dono, fora do código)

1. **Configuração**: conferir nas integrações da plataforma PAGATG `BACKEND_URL` e `INTERNAL_TOKEN` iguais aos que o `api-pagatg` espera. Sem eles o crédito é gravado mas o PAGATG não é avisado.
2. **Backup/PITR** antes de qualquer migration pendente (o drop de tabelas legadas já está refletido no banco; as migrations posteriores seguem o plano 0023).
3. **Medir após o deploy** (2 a 4 semanas): logs `[OfferAccess]` e `Acessos: processados=... erros=...` do cron horário; 404 em `/payments/pix-plan/link-code-details/*` e `/payments/plan-access`; falhas de `PagatgNotifier` (aviso no log); reclamação de cliente sem acesso liberado. Comparar `OfferAccess.expiresAt` com o saldo exibido no PAGATG para os 9 acessos existentes.
4. **Se aparecer divergência**: o `api-pagatg` é externo e não é alterado por este repositório; corrigir o adaptador aqui e reexecutar `decrementAll` (idempotente) ou a rota `bot/admin/pix-plan-access/force-state-by-customer`.
5. **Rollback**: não há flag para voltar ao legado (o código foi removido). Reverter exige `git revert` e restauração de dados; por isso a medição acima precede qualquer remoção adicional.

## Pendências do dono

- Confirmar `PAGATG.BACKEND_URL` e `INTERNAL_TOKEN` no ambiente real.
- Autenticar ou remover `/pagatg/webhook/dom` (plano 0025).
- Rodar o conjunto de testes contra Postgres descartável (`OFFER_TEST_DATABASE_URL` em `127.0.0.1`) antes de cada release.
