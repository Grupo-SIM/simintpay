'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { useToast } from '@/components/ui/Toast';
import { emptyDraft, validatePixel } from '@/features/pixels/pixels';
import { getPixel, savePixel } from '@/features/pixels/pixels.service';
import type { Pixel, PixelSaveInput } from '@/features/pixels/types';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { ApiError } from '@/services/api/types';

const inputClass =
  'h-11 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-[#7c3aed] focus:ring-2 focus:ring-[#7c3aed]/20 disabled:cursor-not-allowed dark:border-white/10 dark:bg-white/5 dark:text-zinc-100 dark:placeholder:text-zinc-500';

/** Campos do pixel (ID + token da API de Conversões) de um nível; o token nunca é exibido. */
export function PixelForm({
  path,
  queryKey,
  label,
  onSaved,
}: {
  path: string;
  queryKey: readonly unknown[];
  /** Nome do nível, para os rótulos de acessibilidade. */
  label: string;
  onSaved?: (pixel: Pixel) => void;
}) {
  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
  const { toast } = useToast();
  const id = useId();
  const query = useQuery({
    queryKey,
    queryFn: () => getPixel(api, path),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
  });
  const [draft, setDraft] = useState<PixelSaveInput | null>(null);
  const pixel = query.data;
  const current = draft ?? (pixel ? emptyDraft(pixel) : null);
  const validation =
    current && pixel ? validatePixel(current, pixel.configured) : null;
  const save = useMutation({
    mutationFn: async () => {
      if (!pixel || !current) throw new Error('Pixel não carregado');
      return savePixel(api, path, pixel.version, current);
    },
    onSuccess: (saved) => {
      setDraft(null);
      void query.refetch();
      toast({ type: 'success', title: 'Pixel salvo' });
      onSaved?.(saved);
    },
  });
  if (query.isPending)
    return (
      <div
        role="status"
        aria-label={`Carregando pixel de ${label}`}
        className="h-24 animate-pulse rounded-lg bg-zinc-200 dark:bg-white/10"
      />
    );
  if (query.isError || !pixel || !current)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar o pixel.{' '}
          {query.error instanceof Error ? query.error.message : ''}
        </p>
        <Button
          type="button"
          variant="outline"
          className="cursor-pointer"
          onClick={() => void query.refetch()}
        >
          Tentar novamente
        </Button>
      </div>
    );
  const conflict = save.error instanceof ApiError && save.error.status === 409;
  const patch = (next: Partial<PixelSaveInput>) => {
    save.reset();
    setDraft({ ...current, ...next });
  };
  const changed =
    current.pixelId.trim() !== (pixel.pixelId ?? '') ||
    Boolean(current.capiToken.trim()) ||
    (pixel.configured && current.isActive !== pixel.isActive) ||
    !pixel.configured;
  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!validation && changed) save.mutate();
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor={`${id}-id`} className="text-sm font-medium">
          ID do pixel
        </label>
        <input
          id={`${id}-id`}
          type="text"
          inputMode="numeric"
          name="meta-pixel-id"
          autoComplete="off"
          placeholder="123456789012345"
          maxLength={25}
          disabled={save.isPending}
          value={current.pixelId}
          onChange={(event) =>
            patch({ pixelId: event.currentTarget.value.replace(/\D+/g, '') })
          }
          className={inputClass}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-token`} className="text-sm font-medium">
          Token da API de Conversões
        </label>
        <input
          id={`${id}-token`}
          type="password"
          name="meta-capi-token"
          autoComplete="new-password"
          spellCheck={false}
          placeholder={
            pixel.configured
              ? `${pixel.tokenHint ?? '••••'} (em branco mantém o atual)`
              : 'Cole o token gerado no Gerenciador de Eventos'
          }
          disabled={save.isPending}
          value={current.capiToken}
          onChange={(event) => patch({ capiToken: event.currentTarget.value })}
          className={inputClass}
        />
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          O token fica guardado cifrado e nunca é exibido de novo.
        </p>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <FormSwitch
          aria-label={`Pixel ativo: ${label}`}
          checked={current.isActive}
          onChange={(isActive) => patch({ isActive })}
        />
        <span>
          {current.isActive
            ? 'Ativo: recebe os eventos.'
            : 'Desativado: não recebe eventos.'}
        </span>
      </div>
      {(validation && changed && draft) || save.isError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {validation && draft
            ? validation
            : conflict
              ? 'Pixel alterado por outra sessão. Recarregue antes de salvar.'
              : save.error?.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {conflict && (
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer"
            onClick={() => {
              save.reset();
              setDraft(null);
              void query.refetch();
            }}
          >
            Recarregar
          </Button>
        )}
        <Button
          type="submit"
          className="cursor-pointer rounded-xl border border-[#7c3aed] bg-[#7c3aed] text-white hover:bg-[#6d28d9] disabled:cursor-not-allowed"
          disabled={
            save.isPending || Boolean(validation) || !changed || conflict
          }
        >
          {save.isPending ? 'Salvando...' : 'Salvar pixel'}
        </Button>
      </div>
    </form>
  );
}

/** Resumo de uma linha do estado do pixel. */
export function PixelStatus({ pixel }: { pixel: Pixel }) {
  if (!pixel.configured)
    return (
      <span className="text-xs text-zinc-500 dark:text-zinc-400">
        Sem pixel
      </span>
    );
  return (
    <span className="text-xs text-zinc-600 dark:text-zinc-300">
      <span className="font-mono">{pixel.pixelId}</span> ·{' '}
      {pixel.isActive ? 'ativo' : 'desativado'}
    </span>
  );
}
