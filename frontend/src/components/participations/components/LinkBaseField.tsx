'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/Button';

const MAX_LINKS = 10;

/** Um ou mais links base; cada um gera um link de afiliado próprio (`?aff=CÓDIGO`). */
export function LinkBaseField({
  value,
  disabled,
  onChange,
}: {
  value: string[];
  disabled: boolean;
  onChange: (value: string[]) => void;
}) {
  const id = useId();
  const rows = value.length ? value : [''];
  const set = (index: number, next: string) =>
    onChange(rows.map((row, i) => (i === index ? next : row)));
  return (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-0`} className="text-sm font-medium">
        Links base
      </label>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={index} className="flex items-center gap-2">
            <input
              id={`${id}-${index}`}
              type="text"
              inputMode="url"
              name="affiliate-link-base"
              autoComplete="url"
              disabled={disabled}
              placeholder="https://sualoja.com.br"
              value={row}
              onChange={(event) => set(index, event.currentTarget.value)}
              className="h-11 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-[#7c3aed] focus:ring-2 focus:ring-[#7c3aed]/20 disabled:cursor-not-allowed dark:border-white/10 dark:bg-white/5 dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
            {rows.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                aria-label={`Remover link base ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {rows.length < MAX_LINKS && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="cursor-pointer disabled:cursor-not-allowed"
          disabled={disabled}
          onClick={() => onChange([...rows, ''])}
        >
          <Plus className="h-4 w-4" />
          Adicionar link base
        </Button>
      )}
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Cada link gera o link pronto com <code>?aff=CÓDIGO</code>.
      </p>
    </div>
  );
}
