'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { CoproductionDialogContent } from '@/components/coproduction/components';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useModalHistory } from '@/hooks/use-modal-history';
import { useCurrentUser } from '@/hooks/use-current-user';
import { getPixelAffiliates } from '@/features/pixels/pixels.service';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import { PixelForm, PixelStatus } from './PixelForm';

export type PixelProduct = 'plataformas' | 'ofertas';

const DESCRIPTION = {
  plataformas:
    'Pixel Meta de toda a plataforma e dos afiliados dela. A SimIntPay só guarda; quem dispara os eventos é a sua integração.',
  ofertas:
    'Pixel Meta desta oferta. Soma-se ao da plataforma e ao do afiliado da venda.',
} as const;

/** Pixel da plataforma/oferta e, na plataforma, o pixel de cada afiliado. */
export function PixelDialog({
  product,
  productId,
  onClose,
}: {
  product: PixelProduct;
  productId: string;
  onClose: () => void;
}) {
  const close = useModalHistory({
    isOpen: true,
    onClose,
    urlKey: 'pixels',
    urlState: `${product}:${productId}`,
  });
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
  const platform = product === 'plataformas';
  const affiliates = useQuery({
    queryKey: ['pixel-affiliates', user?.id, productId],
    queryFn: () => getPixelAffiliates(api, productId),
    enabled: platform && Boolean(user?.id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <CoproductionDialogContent
        title="Pixel Meta"
        description={DESCRIPTION[product]}
        onClose={close}
      >
        <section aria-label="Pixel" className="space-y-3">
          <h3 className="text-sm font-semibold">
            {platform ? 'Pixel da plataforma' : 'Pixel da oferta'}
          </h3>
          <PixelForm
            path={
              platform
                ? endpoints.pixels.platform(productId)
                : endpoints.pixels.offer(productId)
            }
            queryKey={['pixel', user?.id, product, productId]}
            label={platform ? 'plataforma' : 'oferta'}
          />
        </section>
        {platform && (
          <section aria-label="Pixel dos afiliados" className="mt-6 space-y-3">
            <h3 className="text-sm font-semibold">Pixel dos afiliados</h3>
            {affiliates.isPending ? (
              <div
                role="status"
                aria-label="Carregando afiliados"
                className="h-16 animate-pulse rounded-lg bg-zinc-200 dark:bg-white/10"
              />
            ) : affiliates.isError ? (
              <p
                role="alert"
                className="text-sm text-red-600 dark:text-red-400"
              >
                Não foi possível carregar os afiliados.{' '}
                {affiliates.error.message}
              </p>
            ) : affiliates.data.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Nenhum afiliado na plataforma nem nas ofertas dela.
              </p>
            ) : (
              <ul className="space-y-2">
                {affiliates.data.map((row) => (
                  <li
                    key={row.code}
                    className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3 dark:border-white/10 dark:bg-white/5"
                  >
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {row.name || row.code}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          Código <span className="font-mono">{row.code}</span>
                        </p>
                        <PixelStatus pixel={row.pixel} />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="cursor-pointer"
                        aria-label={`Editar pixel de ${row.name || row.code}`}
                        aria-expanded={editing === row.code}
                        onClick={() =>
                          setEditing(editing === row.code ? null : row.code)
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </div>
                    {editing === row.code && (
                      <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-white/10">
                        <PixelForm
                          path={endpoints.pixels.code(productId, row.code)}
                          queryKey={[
                            'pixel-code',
                            user?.id,
                            productId,
                            row.code,
                          ]}
                          label={`afiliado ${row.name || row.code}`}
                          onSaved={() => {
                            void queryClient.invalidateQueries({
                              queryKey: [
                                'pixel-affiliates',
                                user?.id,
                                productId,
                              ],
                            });
                            void affiliates.refetch();
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </CoproductionDialogContent>
    </Dialog>
  );
}
