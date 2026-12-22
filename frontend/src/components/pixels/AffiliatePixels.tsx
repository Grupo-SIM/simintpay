'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useCurrentUser } from '@/hooks/use-current-user';
import { getMyPixels } from '@/features/pixels/pixels.service';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import { PixelForm, PixelStatus } from './PixelForm';

/** O afiliado edita o próprio pixel Meta em cada plataforma em que é afiliado. */
export function AffiliatePixels() {
  const { user } = useCurrentUser();
  const [open, setOpen] = useState<string | null>(null);
  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
  const query = useQuery({
    queryKey: ['pixel-mine', user?.id],
    queryFn: () => getMyPixels(api),
    enabled: Boolean(user?.id && !user.isAdmin),
    retry: false,
  });
  if (!query.data?.length && !query.isError) return null;
  return (
    <section aria-label="Meu pixel Meta" className="space-y-3">
      <h3 className="text-sm font-semibold">Meu pixel Meta</h3>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        As vendas e visitas que vierem pelo seu código também serão enviadas ao
        seu pixel, além dos pixels da plataforma.
      </p>
      {query.isError ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar seus pixels. {query.error.message}
        </p>
      ) : (
        <ul className="space-y-2">
          {query.data?.map((row) => (
            <li
              key={row.platformId}
              className="rounded-lg border border-zinc-200 p-3 dark:border-white/10"
            >
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.name}</p>
                  <PixelStatus pixel={row.pixel} />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="cursor-pointer"
                  aria-expanded={open === row.platformId}
                  onClick={() =>
                    setOpen(open === row.platformId ? null : row.platformId)
                  }
                >
                  {open === row.platformId
                    ? 'Fechar'
                    : row.pixel.configured
                      ? 'Editar pixel'
                      : 'Configurar pixel'}
                </Button>
              </div>
              {open === row.platformId && (
                <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-white/10">
                  <PixelForm
                    path={endpoints.pixels.mineOne(row.platformId)}
                    queryKey={['pixel-mine-one', user?.id, row.platformId]}
                    label={row.name}
                    onSaved={() => void query.refetch()}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
