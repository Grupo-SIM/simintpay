'use client';

import type { ReactNode } from 'react';

import { PortalTooltip } from '@/components/ui/PortalTooltip';
import { cn } from '@/lib/utils';

export const ICON_ACTION_TONES = {
  neutral:
    'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/5 dark:text-zinc-300 dark:hover:bg-white/10',
  emerald:
    'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20',
  violet:
    'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/20',
  amber:
    'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20',
  red: 'border-red-200 bg-red-50 text-red-600 hover:bg-red-100 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20',
  redStrong:
    'border-red-300 bg-red-100 text-red-700 hover:bg-red-200 dark:border-red-500/30 dark:bg-red-500/20 dark:text-red-300 dark:hover:bg-red-500/30',
} as const;

/** Botão de ação só com ícone; o rótulo aparece no tooltip e vira aria-label. */
export function IconAction({
  label,
  tone,
  onClick,
  disabled,
  children,
}: {
  label: string;
  tone: keyof typeof ICON_ACTION_TONES;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <PortalTooltip
      content={
        <div className="rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
          {label}
        </div>
      }
    >
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-50',
          ICON_ACTION_TONES[tone],
        )}
      >
        {children}
      </button>
    </PortalTooltip>
  );
}
