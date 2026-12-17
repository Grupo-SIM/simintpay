import { money } from './PlatformBalanceCard';

export type BalanceTotals = {
  availableCents: number;
};

/** Saldo disponível para saque (accumulated). */
export function BalanceTotalCards({ totals }: { totals: BalanceTotals }) {
  return (
    <div className="flex flex-col justify-between gap-2 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/5">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Saldo disponível para saque
      </p>
      <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
        {money(totals.availableCents)}
      </p>
    </div>
  );
}
