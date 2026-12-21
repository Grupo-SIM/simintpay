'use client';

import { Link2 } from 'lucide-react';
import { CopyButton } from '@/components/ui/CopyButton';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/Popover';
import { affiliateLink } from '@/features/affiliates/affiliates';

const hostOf = (base: string) => {
  try {
    const url = new URL(base);
    return `${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return base;
  }
};

/**
 * Copia o link de afiliado. Com um link base é um botão direto; com vários abre um pop-up
 * em que cada link tem o próprio botão de copiar, identificado pelo endereço.
 */
export function AffiliateLinkCopy({
  bases,
  code,
  label = 'Copiar link',
  iconOnly = false,
  className,
}: {
  bases: readonly string[];
  code: string;
  label?: string;
  iconOnly?: boolean;
  className?: string;
}) {
  if (!bases.length) return null;
  if (bases.length === 1)
    return (
      <CopyButton
        value={affiliateLink(bases[0], code)}
        label={label}
        iconOnly={iconOnly}
        aria-label={label}
        className={className}
      />
    );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={[
            'inline-flex cursor-pointer items-center justify-center gap-2 rounded-md border border-zinc-200 bg-white text-sm font-medium text-zinc-900 transition-all active:scale-95 dark:border-white/10 dark:bg-white/5 dark:text-zinc-100 dark:hover:bg-white/10',
            iconOnly ? 'p-2' : 'px-3 py-2',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <Link2 className="h-4 w-4 opacity-60" />
          {!iconOnly && <span>{label}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Escolha o link a copiar
        </p>
        <ul className="space-y-2">
          {bases.map((base) => (
            <li key={base} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm" title={base}>
                {hostOf(base)}
              </span>
              <CopyButton
                value={affiliateLink(base, code)}
                label="Copiar"
                aria-label={`Copiar link de ${hostOf(base)}`}
                className="px-2 py-1 text-xs"
              />
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
