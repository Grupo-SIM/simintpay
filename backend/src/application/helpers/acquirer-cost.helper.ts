/**
 * Custo da adquirente de uma Transaction, independente de qual adquirente cobrou.
 * O snapshot financeiro guarda o custo realizado na venda; linhas sem snapshot
 * (ou com custo desconhecido) usam o valor gravado em `acquirerFee`.
 */
export function acquirerCostReais(tx: {
  acquirerFee?: unknown;
  financialSnapshot?: unknown;
}): number {
  const snapshot = tx.financialSnapshot as
    { acquirerCost?: { realizedCents?: number | null } } | null | undefined;
  const realized = snapshot?.acquirerCost?.realizedCents;
  if (typeof realized === 'number' && Number.isFinite(realized))
    return Number((realized / 100).toFixed(2));
  return Number(Number(tx.acquirerFee ?? 0).toFixed(2));
}

/**
 * Cashback DOM de uma venda com taxa alvo: custo da SimIntPay fora dos 10% do vendedor e fora do
 * custo da adquirente. Vendas sem taxa alvo (ou anteriores) o mantêm dentro do custo da adquirente.
 */
export function cashbackCostReais(tx: { financialSnapshot?: unknown }): number {
  const cashback = (
    tx.financialSnapshot as { cashbackCents?: number | null } | null | undefined
  )?.cashbackCents;
  return typeof cashback === 'number' && Number.isFinite(cashback)
    ? Number((cashback / 100).toFixed(2))
    : 0;
}
