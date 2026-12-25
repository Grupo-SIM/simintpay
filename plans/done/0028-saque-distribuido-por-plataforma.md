# 0028 — Saque distribuído por plataforma no BalanceLog

## Objetivo

Saque geral (sem plataforma) continua sendo um único `WithdrawRequest`, mas seu efeito na carteira é detalhado em
várias linhas `WITHDRAW_*` do BalanceLog, uma por plataforma. A soma dos saldos por plataforma passa a bater com o saldo
da carteira. O BalanceLog é detalhamento da `Wallet`; `WithdrawRequest.platform` deixa de alimentar saldo por plataforma.

## Decisões

- `WITHDRAW_REQUESTED` (reserva) rateia o bruto proporcionalmente ao saldo disponível de cada bucket positivo
  (`allocateCents`, centavos; sobra na maior parcela). Sem bucket positivo, fica uma linha sem tag (legado).
- Parcela de "Outros" usa `platformTag = null` + `metadata.allocation = 'unidentified'`.
- `WITHDRAW_APPROVED` / `WITHDRAW_REJECTED` reaplicam cada reserva (`metadata.withdrawId`) com mesma tag e valor.
  Sem reserva no log (legado/Atlas), cai em uma linha com `WithdrawRequest.platform`.
- Relatório de saldos lê saldo, bloqueado, "Saque (período)" e pendente dos logs `WITHDRAW_*` por `platformTag`.
  Logs de saque sem tag e sem `allocation` seguem fora de qualquer bucket (histórico não distribuído).
- Saque com plataforma escolhida gera uma linha só, com a tag dela. Sem mudança de schema.

## Passos

- [x] Helper `withdrawal-distribution.ts` (`reserveWithdrawal`, `settleWithdrawal`, `allocateCents`) + teste.
- [x] Reserva: `PrismaWithdrawRepository.createWithWalletLock`, `PlatformFinanceService` (log agora leva `withdrawId`).
- [x] Aprovação/rejeição/aprovação em massa usam `settleWithdrawal`.
- [x] `wallet-balance-report.ts` lê `WITHDRAW_*` do ledger.
- [x] `docs/business-rules.md` atualizado.
- [x] Backfill dos saques gerais anteriores (2026-12-25), com `backend/scripts/backfill-withdrawal-platform-tags.ts`:
      só um saque estava sem tag (R$ 633,00, reserva e aprovação), atribuído a SimIntPay. Depois, nenhuma carteira com
      saque diverge da soma dos buckets e a conciliação carteira x `BalanceLog` não aponta diferenças.
