'use client';

import { useQuery } from '@tanstack/react-query';
import {
  checkoutUrlOferta,
  useClienteApi,
} from '@/app/(dashboard)/cliente/_shared';
import { AffiliateLinkCopy } from '@/components/affiliates/AffiliateLinkCopy';
import { CoproductionDialogContent } from '@/components/coproduction/components';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { Dialog } from '@/components/ui/Dialog';
import { getMyParticipation } from '@/features/affiliates/affiliates.service';
import type {
  AffiliateProduct,
  MyParticipation,
} from '@/features/affiliates/types';
import { formatPercentage } from '@/features/coproduction/coproduction';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useModalHistory } from '@/hooks/use-modal-history';

type Share = MyParticipation['shares'][number];

const ROLES = [
  ['coproducerBps', 'Coprodução', 'do líquido'],
  ['affiliateBps', 'Afiliação', 'do líquido'],
  ['marginCoproducerBps', 'Coprodução SimIntPay', 'da margem'],
  ['marginAffiliateBps', 'Afiliação SimIntPay', 'da margem'],
] as const;

function ShareCard({ share, data }: { share: Share; data: MyParticipation }) {
  const platform = share.product === 'plataformas';
  const affiliate =
    share.affiliateBps !== null || share.marginAffiliateBps !== null;
  const code = share.affiliateCode ?? data.code;
  const bases = platform
    ? data.linkBaseUrls
    : [checkoutUrlOferta(share.offerCode)].filter((url) => url !== null);
  return (
    <li className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-white/10">
      <div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {platform ? 'Plataforma' : 'Oferta'}
        </p>
        <h3 className="font-semibold break-words">{share.name}</h3>
      </div>
      <dl className="space-y-1 text-sm">
        {ROLES.map(([key, label, base]) => {
          const bps = share[key];
          return bps === null ? null : (
            <div key={key} className="flex flex-wrap justify-between gap-2">
              <dt className="text-zinc-500 dark:text-zinc-400">{label}</dt>
              <dd className="font-semibold">
                {formatPercentage(bps)}% {base}
              </dd>
            </div>
          );
        })}
      </dl>
      {share.paidOnOwnLink && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Em vendas pelo seu link você recebe só a parte de{' '}
          {share.paidOnOwnLink === 'affiliate' ? 'afiliação' : 'coprodução'}.
        </p>
      )}
      {affiliate &&
        code &&
        (bases.length ? (
          <AffiliateLinkCopy
            bases={bases}
            code={code}
            label="Copiar link de afiliado"
          />
        ) : (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {platform
              ? 'A plataforma ainda não cadastrou um link base. Use o seu código.'
              : 'Oferta inativa: sem link de checkout.'}
          </p>
        ))}
    </li>
  );
}

export function MyParticipationDialog({
  product,
  productId,
  onClose,
}: {
  product: AffiliateProduct;
  productId: string;
  onClose: () => void;
}) {
  const close = useModalHistory({
    isOpen: true,
    onClose,
    urlKey: 'my-participation',
    urlState: `${product}:${productId}`,
  });
  const api = useClienteApi();
  const { user } = useCurrentUser();
  const query = useQuery({
    queryKey: ['my-participation', user?.id, product, productId],
    queryFn: () => getMyParticipation(api, product, productId),
    enabled: Boolean(user?.id),
    retry: false,
    refetchOnMount: 'always',
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <CoproductionDialogContent
        title="Participações"
        description="Sua porcentagem e seus links de afiliado. Somente leitura."
        onClose={close}
      >
        {query.isError ? (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Não foi possível carregar suas participações.{' '}
              {query.error.message}
            </p>
            <Button
              variant="outline"
              className="cursor-pointer"
              onClick={() => void query.refetch()}
            >
              Tentar novamente
            </Button>
          </div>
        ) : !query.data ? (
          <div
            role="status"
            aria-label="Carregando participações"
            className="animate-pulse space-y-4"
          >
            <div className="h-28 rounded-xl bg-zinc-200 dark:bg-white/10" />
            <div className="h-28 rounded-xl bg-zinc-200 dark:bg-white/10" />
          </div>
        ) : (
          <>
            {query.data.code && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>
                  Seu código{' '}
                  <strong className="font-mono">{query.data.code}</strong>
                </span>
                <CopyButton
                  value={query.data.code}
                  label="Copiar código"
                  className="cursor-pointer px-2 py-1 text-xs"
                />
              </div>
            )}
            <ul className="space-y-3">
              {query.data.shares.map((share) => (
                <ShareCard key={share.id} share={share} data={query.data} />
              ))}
            </ul>
          </>
        )}
      </CoproductionDialogContent>
    </Dialog>
  );
}
