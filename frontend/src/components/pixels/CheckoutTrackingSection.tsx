'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { useToast } from '@/components/ui/Toast';
import {
  CHECKOUT_EVENTS,
  deliveryLabel,
  eventLabel,
  getCheckoutTracking,
  getTrackingDeliveries,
  LEVEL_LABEL,
  saveCheckoutTracking,
  type CheckoutTrackingConfig,
  type ConsentMode,
  type TrackingDelivery,
} from '@/features/pixels/checkout-tracking';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import { ApiError } from '@/services/api/types';

const muted = 'text-xs text-zinc-500 dark:text-zinc-400';
const CONSENT_MODES: { value: ConsentMode; label: string; text: string }[] = [
  {
    value: 'granted-only',
    label: 'Só com consentimento',
    text: 'Só envia quando o link do checkout traz consent=granted. Sem essa informação, nada é enviado.',
  },
  {
    value: 'unless-rejected',
    label: 'Salvo se recusado',
    text: 'Envia sempre, menos quando o link traz consent=rejected. Você responde pelo aviso de privacidade ao visitante.',
  },
];
const TONE: Partial<Record<TrackingDelivery['status'], string>> = {
  delivered: 'text-emerald-700 dark:text-emerald-400',
  failed: 'text-red-600 dark:text-red-400',
};

/** Rastreio do checkout da plataforma: liga/desliga, eventos, consentimento e entregas recentes. */
export function CheckoutTrackingSection({
  platformId,
}: {
  platformId: string;
}) {
  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
  const { toast } = useToast();
  const id = useId();
  const path = endpoints.pixels.checkout(platformId);
  const query = useQuery({
    queryKey: ['checkout-tracking', platformId],
    queryFn: () => getCheckoutTracking(api, path),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = useState<CheckoutTrackingConfig | null>(null);
  const current = draft ?? query.data;
  const save = useMutation({
    mutationFn: (config: CheckoutTrackingConfig) =>
      saveCheckoutTracking(api, path, config),
    onSuccess: async () => {
      await query.refetch();
      setDraft(null);
      toast({ type: 'success', title: 'Rastreio do checkout salvo' });
    },
  });
  if (query.isPending)
    return (
      <div
        role="status"
        aria-label="Carregando rastreio do checkout"
        className="h-24 animate-pulse rounded-lg bg-zinc-200 dark:bg-white/10"
      />
    );
  if (!current)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar o rastreio do checkout.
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
  const patch = (next: Partial<CheckoutTrackingConfig>) => {
    save.reset();
    setDraft({ ...current, ...next });
  };
  return (
    <section
      aria-label="Rastreio do checkout"
      className="space-y-4 border-t border-zinc-200 pt-5 dark:border-white/10"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 id={`${id}-title`} className="text-sm font-semibold">
            Rastreio do checkout
          </h3>
          <p className={muted}>
            O checkout envia os eventos à Meta pelo navegador e pelo servidor.
            Só o pixel mais específico recebe: afiliado, depois oferta, depois
            plataforma.
          </p>
        </div>
        <FormSwitch
          aria-labelledby={`${id}-title`}
          checked={current.enabled}
          onChange={(enabled) => patch({ enabled })}
        />
      </div>
      {current.enabled && (
        <>
          <ul className="space-y-3">
            {CHECKOUT_EVENTS.map((event) => (
              <li
                key={event.name}
                className="flex items-center justify-between gap-4"
              >
                <div>
                  <span id={`${id}-${event.name}`} className="text-sm">
                    {event.label}
                  </span>{' '}
                  <span className={muted}>{event.name}</span>
                  {'hint' in event && <p className={muted}>{event.hint}</p>}
                </div>
                <FormSwitch
                  aria-labelledby={`${id}-${event.name}`}
                  checked={current.events.includes(event.name)}
                  onChange={(on) =>
                    patch({
                      events: on
                        ? [...current.events, event.name]
                        : current.events.filter((e) => e !== event.name),
                    })
                  }
                />
              </li>
            ))}
          </ul>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Consentimento</legend>
            {CONSENT_MODES.map((mode) => (
              <label
                key={mode.value}
                className="flex cursor-pointer items-start gap-3"
              >
                <input
                  type="radio"
                  name={`${id}-consent`}
                  className="mt-1 accent-[#7c3aed]"
                  checked={current.consentMode === mode.value}
                  onChange={() => patch({ consentMode: mode.value })}
                />
                <span>
                  <span className="block text-sm">{mode.label}</span>
                  <span className={muted}>{mode.text}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {conflict
            ? 'Rastreio alterado por outra sessão. Recarregue antes de salvar.'
            : save.error.message}
        </p>
      )}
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
          type="button"
          className="cursor-pointer rounded-xl border border-[#7c3aed] bg-[#7c3aed] text-white hover:bg-[#6d28d9] disabled:cursor-not-allowed"
          disabled={!draft || save.isPending || conflict}
          onClick={() => save.mutate(current)}
        >
          {save.isPending ? 'Salvando...' : 'Salvar rastreio'}
        </Button>
      </div>
      {query.data?.enabled && <Deliveries platformId={platformId} />}
    </section>
  );
}

function Deliveries({ platformId }: { platformId: string }) {
  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
  const query = useQuery({
    queryKey: ['checkout-tracking-deliveries', platformId],
    queryFn: () =>
      getTrackingDeliveries(
        api,
        endpoints.pixels.checkoutDeliveries(platformId),
      ),
    retry: false,
    gcTime: 0,
  });
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium">Entregas recentes</h4>
        <Button
          type="button"
          variant="outline"
          className="cursor-pointer disabled:cursor-not-allowed"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Atualizar
        </Button>
      </div>
      {query.isError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar as entregas.
        </p>
      ) : query.data?.length === 0 ? (
        <p className={muted}>Nenhum evento enviado ainda.</p>
      ) : (
        <ul className="max-h-64 divide-y divide-zinc-200 overflow-y-auto dark:divide-white/10">
          {query.data?.map((row) => (
            <li key={row.id} className="flex justify-between gap-4 py-2">
              <div className="min-w-0">
                <p className="text-sm">{eventLabel(row.eventName)}</p>
                <p className={muted}>
                  {new Date(row.eventAt).toLocaleString('pt-BR')} · pixel{' '}
                  {row.pixelId} ({LEVEL_LABEL[row.level] ?? row.level})
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className={`text-sm ${TONE[row.status] ?? ''}`}>
                  {deliveryLabel(row)}
                </p>
                <p className={muted}>{row.lastError ?? '\u00a0'}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
