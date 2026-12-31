'use client';

import { cn, getPlatformBadgeClass } from '@/lib/utils';
import { availableBalance, formatCurrency } from './wallet-display';

export type CarteiraUser = {
  name: string;
  simpayUser?: { email?: string | null } | null;
  platformEntries?: { id: string; platform: string }[];
  balance?: number;
  lockedBalance?: number;
  balanceAttribution?: {
    platformTag?: string;
    balanceCents?: number;
    pendingWithdrawalsGrossCents?: number;
  }[];
};

export function CarteiraDetalhes({
  user,
  platformName,
}: {
  user: CarteiraUser;
  platformName: (tag: string) => string;
}) {
  const locked = user.lockedBalance ?? 0;
  const available = availableBalance(user.balance ?? 0, locked);
  const platformBalances = (user.balanceAttribution ?? []).filter(
    (a): a is typeof a & { platformTag: string } => Boolean(a.platformTag),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-zinc-100 bg-zinc-50 px-3 py-2 dark:border-white/5 dark:bg-white/5">
        <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
          {user.name}
        </p>
        {user.simpayUser?.email && (
          <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
            {user.simpayUser.email}
          </p>
        )}
        <div className="mt-1.5 flex flex-wrap gap-1">
          {(user.platformEntries ?? []).map((p) => (
            <span
              key={p.id}
              className={cn(
                'rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                getPlatformBadgeClass(p.platform),
              )}
            >
              {platformName(p.platform)}
            </span>
          ))}
        </div>
      </div>
      <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
        Saldo total
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-500/20 dark:bg-emerald-500/10">
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-300">
            Disponível
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
            {formatCurrency(available)}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-500/20 dark:bg-amber-500/10">
          <p className="text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-300">
            Bloqueado
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-amber-700 dark:text-amber-300">
            {formatCurrency(locked)}
          </p>
        </div>
      </div>
      {platformBalances.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
            Saldo por plataforma
          </p>
          {platformBalances.map((a) => {
            const pendingCents = a.pendingWithdrawalsGrossCents ?? 0;
            const platformAvailable =
              availableBalance(a.balanceCents ?? 0, pendingCents) / 100;
            return (
              <div
                key={a.platformTag}
                className="flex items-center justify-between rounded-lg border border-zinc-100 px-3 py-1.5 text-sm dark:border-white/5"
              >
                <span className="text-zinc-700 dark:text-zinc-300">
                  {platformName(a.platformTag)}
                </span>
                <span className="tabular-nums text-zinc-800 dark:text-zinc-200">
                  {formatCurrency(platformAvailable)}
                  {pendingCents > 0 && (
                    <span className="ml-2 text-xs text-amber-600">
                      ({formatCurrency(pendingCents / 100)} bloq.)
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
