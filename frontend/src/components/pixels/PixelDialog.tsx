'use client';

import { useQuery } from '@tanstack/react-query';
import { CoproductionDialogContent } from '@/components/coproduction/components';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useModalHistory } from '@/hooks/use-modal-history';
import { getPixelRoles } from '@/features/pixels/pixels.service';
import type { PixelRole } from '@/features/pixels/types';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import {
  CheckoutTrackingSection,
  TrackingDeliveries,
} from './CheckoutTrackingSection';
import { PixelForm } from './PixelForm';

export type PixelProduct = 'plataformas' | 'ofertas';
/** `owner`: dono ou admin edita o pixel do nível; `participant`: afiliado/coprodutor edita só o seu. */
export type PixelMode = 'owner' | 'participant';

const DESCRIPTION = {
  plataformas:
    'Pixel Meta da plataforma. Recebe os eventos da sua integração e os do checkout. Vale quando a oferta ou o afiliado da venda não tem pixel próprio.',
  ofertas:
    'Pixel Meta desta oferta, independente do da plataforma. Também recebe os eventos do checkout. Por ser mais específico, tem prioridade sobre o da plataforma, e o do afiliado da venda tem prioridade sobre ambos. Também vale para oferta avulsa.',
} as const;

const ROLES: Record<PixelRole, { title: string; text: string }> = {
  affiliate: {
    title: 'Meu pixel como afiliado',
    text: 'As vendas e visitas que vierem pelo seu código são enviadas ao seu pixel, no lugar do pixel da oferta e da plataforma.',
  },
  coproducer: {
    title: 'Meu pixel como coprodutor',
    text: 'Recebe junto do pixel da oferta ou da plataforma que valer na venda, exceto quando a venda tem pixel de afiliado.',
  },
};

function ParticipantPixels({
  product,
  productId,
}: {
  product: PixelProduct;
  productId: string;
}) {
  const { user } = useCurrentUser();
  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
  const offer = product === 'ofertas';
  const roles = useQuery({
    queryKey: ['pixel-roles', user?.id, product, productId],
    queryFn: () =>
      getPixelRoles(
        api,
        offer
          ? endpoints.pixels.mineOffer(productId)
          : endpoints.pixels.minePlatform(productId),
      ),
    enabled: Boolean(user?.id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (roles.isPending)
    return (
      <div
        role="status"
        aria-label="Carregando seus pixels"
        className="h-24 animate-pulse rounded-lg bg-zinc-200 dark:bg-white/10"
      />
    );
  if (roles.isError)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Não foi possível carregar seus pixels. {roles.error.message}
        </p>
        <Button
          type="button"
          variant="outline"
          className="cursor-pointer"
          onClick={() => void roles.refetch()}
        >
          Tentar novamente
        </Button>
      </div>
    );
  return (
    <div className="space-y-6">
      {(['affiliate', 'coproducer'] as const)
        .filter((role) => roles.data[role])
        .map((role) => (
          <section
            key={role}
            aria-label={ROLES[role].title}
            className="space-y-3"
          >
            <h3 className="text-sm font-semibold">{ROLES[role].title}</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {ROLES[role].text}
            </p>
            <PixelForm
              path={
                offer
                  ? endpoints.pixels.selfOffer(productId, role)
                  : endpoints.pixels.selfPlatform(productId, role)
              }
              queryKey={['pixel-self', user?.id, product, productId, role]}
              label={ROLES[role].title.toLowerCase()}
              initialPixel={roles.data[role]?.pixel}
            />
          </section>
        ))}
    </div>
  );
}

/** Pixel do nível (dono/admin) ou o pixel pessoal de quem participa (afiliado/coprodutor). */
export function PixelDialog({
  product,
  productId,
  mode = 'owner',
  onClose,
}: {
  product: PixelProduct;
  productId: string;
  mode?: PixelMode;
  onClose: () => void;
}) {
  const close = useModalHistory({
    isOpen: true,
    onClose,
    urlKey: 'pixels',
    urlState: `${product}:${productId}`,
  });
  const { user } = useCurrentUser();
  const platform = product === 'plataformas';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <CoproductionDialogContent
        title="Pixel Meta"
        description={
          mode === 'owner'
            ? DESCRIPTION[product]
            : 'Seu pixel pessoal. Recebe os eventos da integração da plataforma e os do checkout. Só você vê e edita estes dados.'
        }
        onClose={close}
      >
        {mode === 'owner' ? (
          <div className="space-y-5">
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
            {platform ? (
              <CheckoutTrackingSection platformId={productId} />
            ) : (
              <TrackingDeliveries
                path={endpoints.pixels.offerDeliveries(productId)}
              />
            )}
          </div>
        ) : (
          <ParticipantPixels product={product} productId={productId} />
        )}
      </CoproductionDialogContent>
    </Dialog>
  );
}
