/** Formata um valor em reais no padrão brasileiro usado nas telas do admin. */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

/**
 * Saldo disponível: total menos o reservado em saques pendentes, nunca negativo.
 * Mesma regra do backend em `/me` e no resumo de saques.
 */
export function availableBalance(balance: number, locked: number): number {
  return Math.max(0, balance - locked);
}

/** Saldo disponível de uma linha do CSV de contas; `null` quando o saldo está indisponível. */
export function exportAvailableBalance(
  saldo: number | null,
  saldoBloqueado: number | null,
): number | null {
  return saldo === null ? null : availableBalance(saldo, saldoBloqueado ?? 0);
}
