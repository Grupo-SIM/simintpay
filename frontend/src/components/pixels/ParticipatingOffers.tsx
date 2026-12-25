'use client';

import { useQuery } from '@tanstack/react-query';
import { MyParticipationButton } from '@/components/participations/MyParticipationButton';
import { useCurrentUser } from '@/hooks/use-current-user';
import { getParticipatingOffers } from '@/features/pixels/pixels.service';
import type { PixelRole } from '@/features/pixels/types';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import { PixelButton } from './PixelButton';

const ROLE_LABEL: Record<PixelRole, string> = {
  affiliate: 'Afiliado',
  coproducer: 'Coprodutor',
};

/**
 * Ofertas em que o usuário consta na lista de afiliados ou no acordo de co-produção da própria oferta
 * (participação herdada da plataforma fica na tela de plataformas). Somente leitura: só nome e papéis,
 * com o botão do pixel pessoal. Some quando não há nenhuma.
 */
export function ParticipatingOffers() {
  const { user } = useCurrentUser();
  const query = useQuery({
    queryKey: ['pixel-participating-offers', user?.id],
    queryFn: () =>
      getParticipatingOffers(
        createApiClient({
          baseUrl: getDefaultApiBaseUrl(),
          getToken: () => localStorage.getItem('access_token'),
        }),
        endpoints.pixels.mineOffers,
      ),
    enabled: Boolean(
      user &&
      !user.isAdmin &&
      (!user.isClient || user.clientStatus === 'APPROVED'),
    ),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const offers = query.data ?? [];
  if (!offers.length) return null;
  return (
    <section
      aria-label="Ofertas em que participo"
      className="space-y-3 rounded-2xl border border-zinc-200 p-4 dark:border-white/10"
    >
      <div>
        <h2 className="text-base font-semibold">Ofertas em que participo</h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Ofertas de outros donos em que você é afiliado ou coprodutor. Aqui
          você vê a sua participação, copia seus links e edita o seu pixel.
        </p>
      </div>
      <ul className="divide-y divide-zinc-200 dark:divide-white/10">
        {offers.map((offer) => (
          <li
            key={offer.offerId}
            className="flex flex-wrap items-center justify-between gap-3 py-2"
          >
            <span className="flex min-w-0 flex-col gap-1">
              <span className="truncate font-medium">{offer.name}</span>
              <span className="flex flex-wrap gap-1">
                {offer.roles.map((role) => (
                  <span
                    key={role}
                    className="rounded-full border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:border-white/10 dark:bg-white/5 dark:text-zinc-300"
                  >
                    {ROLE_LABEL[role]}
                  </span>
                ))}
              </span>
            </span>
            <span className="flex flex-wrap gap-2">
              <MyParticipationButton
                product="ofertas"
                productId={offer.offerId}
              />
              <PixelButton
                product="ofertas"
                productId={offer.offerId}
                mode="participant"
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
