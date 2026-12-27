'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton';
import { useToast } from '@/components/ui/Toast';
import { emptyDraft, validatePixel } from '@/features/pixels/pixels';
import {
  getPixel,
  removePixel,
  savePixel,
  sendTestPixelEvent,
} from '@/features/pixels/pixels.service';
import { Check, Trash2 } from 'lucide-react';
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
  initialPixel,
  onSaved,
}: {
  path: string;
  queryKey: readonly unknown[];
  /** Nome do nível, para os rótulos de acessibilidade. */
  label: string;
  /** Estado já lido por quem renderiza; dispensa a leitura e o carregamento próprios. */
  initialPixel?: Pixel;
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
    initialData: initialPixel,
    refetchOnMount: initialPixel ? false : 'always',
  });
  const [draft, setDraft] = useState<PixelSaveInput | null>(null);
  const [testCode, setTestCode] = useState('');
  const pixel = query.data;
  const current = draft ?? (pixel ? emptyDraft(pixel) : null);
  const validation =
    current && pixel ? validatePixel(current, pixel.configured) : null;
  const testEvent = useMutation({
    mutationFn: () => sendTestPixelEvent(api, path, testCode),
  });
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
  const remove = useMutation({
    mutationFn: async () => {
      if (!pixel) throw new Error('Pixel não carregado');
      return removePixel(api, path, pixel.version);
    },
    onSuccess: (removed) => {
      setDraft(null);
      void query.refetch();
      toast({ type: 'success', title: 'Pixel removido' });
      onSaved?.(removed);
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
      {(validation && changed && draft) || save.isError || remove.isError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {validation && draft
            ? validation
            : conflict
              ? 'Pixel alterado por outra sessão. Recarregue antes de salvar.'
              : (save.error ?? remove.error)?.message}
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
        {pixel.configured && (
          <ConfirmActionButton
            variant="outline"
            className="cursor-pointer disabled:cursor-not-allowed"
            label="Remover pixel"
            confirmation="Remover o pixel e o token? Confirme em até 3 segundos."
            confirmContent={<Check aria-hidden className="h-4 w-4" />}
            disabled={save.isPending || remove.isPending}
            onConfirm={() => remove.mutate()}
          >
            <Trash2 aria-hidden className="h-4 w-4" />
            Remover pixel
          </ConfirmActionButton>
        )}
      </div>
      {pixel.configured && (
        <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-white/10">
          <label
            htmlFor={`${id}-test-code`}
            className="block text-xs font-medium"
          >
            Código de teste da Meta (Eventos de Teste)
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={`${id}-test-code`}
              type="text"
              autoComplete="off"
              placeholder="TEST12345"
              maxLength={64}
              disabled={testEvent.isPending}
              value={testCode}
              onChange={(event) => {
                testEvent.reset();
                setTestCode(event.currentTarget.value);
              }}
              className={`${inputClass} min-w-0 flex-1`}
            />
            <Button
              type="button"
              variant="outline"
              className="cursor-pointer disabled:cursor-not-allowed"
              disabled={testEvent.isPending || testCode.trim().length < 3}
              onClick={() => testEvent.mutate()}
            >
              {testEvent.isPending ? 'Enviando...' : 'Enviar evento de teste'}
            </Button>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Envia um PageView de exemplo sem salvar o código. Segundo a Meta,
            eventos com código de teste também contam na medição dos anúncios.
          </p>
          {testEvent.data?.ok && (
            <p
              role="status"
              className="text-xs text-emerald-700 dark:text-emerald-400"
            >
              Evento de teste aceito pela Meta. Confira em &ldquo;Eventos de
              Teste&rdquo; no Gerenciador de Eventos.
            </p>
          )}
          {(testEvent.isError || (testEvent.data && !testEvent.data.ok)) && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {testEvent.data?.error ??
                (testEvent.error instanceof Error
                  ? testEvent.error.message
                  : 'Não foi possível enviar o evento de teste.')}
            </p>
          )}
        </div>
      )}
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
      <span className="font-mono">{pixel.pixelId}</span> · ativo
    </span>
  );
}
