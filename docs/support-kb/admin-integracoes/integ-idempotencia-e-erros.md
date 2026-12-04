---
id: integ-idempotencia-e-erros
titulo: Idempotência e códigos de erro comuns da API (PAYMENT_PROCESSING, LEDGER_REFERENCE_CONFLICT, PLATFORM_CAPABILITY_UNAVAILABLE...)
persona: integrador
visibilidade: integrador
area: integracoes/erros
palavras_chave:
  [
    idempotência,
    idempotency-key,
    PAYMENT_PROCESSING,
    IDEMPOTENCY_CONFLICT,
    LEDGER_REFERENCE_CONFLICT,
    PLATFORM_CAPABILITY_UNAVAILABLE,
    ACQUIRER_OPERATION_UNSUPPORTED,
    QUOTE_CHANGED,
    PAYMENT_LANE_DISABLED,
    SHARED_WALLET_MAINTENANCE_FORBIDDEN,
    FEE_POLICY_UNAVAILABLE,
    409,
    422,
  ]
fontes:
  - backend/src/modules/unified-platform/payments/platform-payments.service.ts
  - backend/src/modules/unified-platform/finance/platform-finance.service.ts
  - backend/src/modules/platform-core/platform-adapters.ts
  - docs/business-rules.md
  - docs/guides/delivery-canonical-integration.md
---

# Idempotência e erros comuns

**Objetivo**
Ajudar a interpretar erros HTTP/códigos da API canônica e a repetir chamadas com segurança.

**Pré-requisitos**

- Saber qual rota falhou (pagamentos, saques, importação de lançamentos, webhooks, manutenção).

## Passo a passo

1. Gere uma chave única por tentativa de negócio (UUID) e **persista antes de enviar**.
2. Em timeout/erro de rede, repita **com a mesma chave e o mesmo corpo**, ou consulte a tentativa (`GET /platforms/:tag/merchants/:companyId/payment-attempts/:key` no Delivery; `GET /platforms/:tag/payments/:paymentId`).
3. Só gere nova chave após resultado terminal comprovado (aprovado, recusado, falhou).
4. Leia o campo `code` do corpo do erro (quando existir) e use a tabela abaixo.

## Resultado/estados

- Pagamentos: chave idempotente por plataforma/comerciante; replay exige contrato idêntico (inclusive digest do cartão). Falha de transporte incerta mantém o rascunho e responde `PAYMENT_PROCESSING` nas novas tentativas.
- Saques: `idempotencyKey` vinculada à plataforma (e comerciante); replay não cria nova reserva nem notificação.
- Importação de lançamentos: referência duplicada preserva o lançamento original.

## Regras e limites

- `PAYMENT_PROCESSING` e `IDEMPOTENCY_CONFLICT` **não** significam recusa do cartão.
- Chave com outro contrato: conflito, nunca "atualiza" a cobrança anterior.
- Centavos inteiros; campos desconhecidos viram 400.

## Erros e mensagens comuns

| Código/mensagem                                            | HTTP | Causa                                                                                                                                                                                | Solução                                                                 |
| ---------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `PAYMENT_PROCESSING`                                       | 409  | Tentativa anterior ainda sem referência da adquirente/concorrente                                                                                                                    | Aguarde e consulte pela mesma chave; não recobre                        |
| `IDEMPOTENCY_CONFLICT`                                     | 409  | Mesma chave, dados diferentes                                                                                                                                                        | Reenvie com o corpo original ou use nova chave se for outra operação    |
| `QUOTE_CHANGED`                                            | 409  | `expectedTotalCents` diferente da cotação atual (traz o atual)                                                                                                                       | Recotar e confirmar com o comprador                                     |
| `PAYMENT_LANE_DISABLED`                                    | 422  | Modalidade desabilitada na plataforma                                                                                                                                                | Usar outra modalidade ou pedir habilitação ao admin                     |
| `PLATFORM_CAPABILITY_UNAVAILABLE`                          | 422  | Capacidade não suportada para a plataforma/adquirente (traz `capability`, ex. `webhooks.net-snapshot`, `webhooks.<acquirer>`, `mail/vm-access` fora da Atlas, assinatura via Frendz) | Usar a capacidade correta; se necessária, engenharia implementa adapter |
| `LEDGER_REFERENCE_CONFLICT`                                | 409  | Mesma referência com conta/plataforma/valor diferentes na importação `POST /platforms/:tag/finance/entries`                                                                          | Conferir a referência; reenvio idêntico é seguro                        |
| `ACQUIRER_OPERATION_UNSUPPORTED`                           | 422  | Operação DOM em adquirente diferente                                                                                                                                                 | Usar adquirente configurada                                             |
| `COPRODUCTION_BASE_INVALID` / `COPRODUCTION_BASE_REQUIRED` | 400  | Detalhamento itens/frete ausente ou incoerente                                                                                                                                       | Enviar `itemsAmountCents` + `deliveryAmountCents` somando `amountCents` |
| `FEE_MISMATCH`                                             | 409  | Contrato `allocation` depreciado                                                                                                                                                     | Migrar para cotação                                                     |
| `SHARED_WALLET_MAINTENANCE_FORBIDDEN`                      | 422  | Manutenção de carteira sem vínculo exclusivo (dono com várias plataformas)                                                                                                           | Operação bloqueada por segurança; engenharia                            |
| `LEDGER_NET_MISMATCH`                                      | 409  | Líquido informado na importação diferente do calculado (traz `expectedNetAmountCents`)                                                                                               | Reenviar com o líquido esperado                                         |
| `PLATFORM_OWNER_CHANGED`                                   | 409  | Dono da plataforma mudou durante a importação                                                                                                                                        | Repetir após conferir o dono                                            |
| `FEE_POLICY_UNAVAILABLE`                                   | 422  | Política de taxas/saque não configurada                                                                                                                                              | Admin configurar em `/admin/taxas`                                      |
| "Já existe saque em processamento"                         | 409  | Saque pendente por vez                                                                                                                                                               | Aguardar decisão                                                        |
| "Chave de idempotência reutilizada com outra operação"     | 409  | Chave de saque em outro contrato                                                                                                                                                     | Nova chave                                                              |
| "Contexto da plataforma mudou"                             | 409  | Dono/plataforma alterado durante a operação                                                                                                                                          | Repetir                                                                 |

## Perguntas frequentes

1. **`PAYMENT_PROCESSING` é falha?** Não; é proteção contra cobrança duplicada.
2. **Quanto tempo esperar?** Não há prazo no código; consulte periodicamente (polling da DOM a cada 5s internamente).
3. **422 `PLATFORM_CAPABILITY_UNAVAILABLE` sempre indica bug?** Não; indica capacidade não implementada para o contrato.
4. **Posso reutilizar a chave após falha?** Só para repetir a mesma operação.
5. **Cartão recusado gera `PAYMENT_PROCESSING`?** Não.

## Quando escalar

- Rascunho preso em `PAYMENT_PROCESSING`, conflitos de ledger inexplicáveis, 5xx recorrentes: engenharia com `transactionId`/chave (nunca com dados de cartão).

## Lacunas/incertezas

- Mensagem textual exata de cada 400 de validação varia por DTO; use `message` retornado.
