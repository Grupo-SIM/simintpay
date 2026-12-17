import { formatBRL } from '@/lib/utils';

export type WalletBucket = {
  key: string;
  kind: 'platform' | 'simintpay' | 'unidentified';
  tag: string | null;
  name: string;
  isActive: boolean | null;
  balanceCents: number;
  lockedCents: number;
  availableCents: number;
};

export const money = (cents: number) => formatBRL(cents / 100);

/** Saldo disponível; one layout for users, platforms and buckets. */
export function BalanceCard({
  title,
  subtitle,
  availableCents,
  onClick,
}: {
  title: string;
  subtitle?: string | null;
  availableCents: number;
  onClick?: () => void;
}) {
  const className =
    'flex flex-col justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5 text-left shadow-sm dark:border-white/10 dark:bg-white/5' +
    (onClick
      ? ' cursor-pointer transition hover:border-gray-300 hover:shadow-md'
      : '');
  const body = (
    <>
      <div className="min-w-0">
        <h3 className="truncate font-semibold">{title}</h3>
        {subtitle && (
          <p className="truncate text-xs text-zinc-500">{subtitle}</p>
        )}
      </div>
      <dl className="flex flex-col gap-3">
        <div>
          <dt className="text-xs text-zinc-500 dark:text-zinc-400">
            Saldo disponível para saque
          </dt>
          <dd className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {money(availableCents)}
          </dd>
        </div>
      </dl>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

export function PlatformBalanceCard({ bucket }: { bucket: WalletBucket }) {
  return (
    <BalanceCard
      title={bucket.name}
      subtitle={bucket.isActive === false ? 'Inativa' : null}
      availableCents={bucket.availableCents}
    />
  );
}
