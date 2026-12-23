import { Check, Crosshair, Minus } from 'lucide-react';
import { PortalTooltip } from '@/components/ui/PortalTooltip';

const tip = (text: string) => (
  <div className="rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
    {text}
  </div>
);

/**
 * Indicador (somente leitura) de que a pessoa tem ou não pixel Meta neste nível. Ícone e selo mudam,
 * não só a cor; o rótulo vale para leitor de tela e para o tooltip.
 */
export function PixelIndicator({ configured }: { configured: boolean }) {
  const label = configured ? 'Pixel Meta configurado' : 'Sem pixel Meta';
  return (
    <PortalTooltip content={tip(label)}>
      <span
        role="img"
        aria-label={label}
        data-pixel-state={configured ? 'configured' : 'missing'}
        tabIndex={0}
        className={`relative mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full border outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/40 ${
          configured
            ? 'border-[#7c3aed]/30 bg-[#7c3aed]/10 text-[#6d28d9] dark:text-[#c4b5fd]'
            : 'border-dashed border-zinc-300 bg-transparent text-zinc-400 dark:border-white/20 dark:text-zinc-500'
        }`}
      >
        <Crosshair aria-hidden className="size-4" />
        <span
          aria-hidden
          className={`absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full border border-white text-white dark:border-zinc-900 ${
            configured ? 'bg-emerald-600' : 'bg-zinc-400 dark:bg-zinc-600'
          }`}
        >
          {configured ? (
            <Check className="size-2.5" strokeWidth={3} />
          ) : (
            <Minus className="size-2.5" strokeWidth={3} />
          )}
        </span>
      </span>
    </PortalTooltip>
  );
}
