'use client';

import { CoproductionDialogContent } from '@/components/coproduction/components';
import { Dialog } from '@/components/ui/Dialog';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useModalHistory } from '@/hooks/use-modal-history';
import type { PixelRole } from '@/features/pixels/types';
import { endpoints } from '@/services/api/endpoints';
import { PixelForm } from './PixelForm';
import type { PixelProduct } from './PixelDialog';

const ROLES: Record<PixelRole, { title: string; text: string }> = {
  affiliate: {
    title: 'Pixel como afiliado',
    text: 'Vendas e visitas pelo código desta pessoa vão para este pixel, no lugar do pixel da oferta e da plataforma.',
  },
  coproducer: {
    title: 'Pixel como coprodutor',
    text: 'Recebe junto do pixel da oferta ou da plataforma que valer na venda, exceto quando a venda tem pixel de afiliado.',
  },
};

/**
 * Dono/admin configura o pixel Meta de uma pessoa listada no nível (plataforma ou oferta). O token nunca
 * volta: só a pista. A própria pessoa continua editando o dela; os dois caminhos usam as mesmas linhas.
 */
export function PersonPixelDialog({
  product,
  productId,
  personRef,
  label,
  roles,
  onChanged,
  onClose,
}: {
  product: PixelProduct;
  productId: string;
  personRef: string;
  /** Nome ou e-mail exibido no modal de participações. */
  label: string;
  roles: readonly PixelRole[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const close = useModalHistory({
    isOpen: true,
    onClose,
    urlKey: 'person-pixel',
    urlState: `${product}:${productId}`,
  });
  const { user } = useCurrentUser();
  const level = product === 'ofertas' ? 'oferta' : 'plataforma';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <CoproductionDialogContent
        title={`Pixel Meta de ${label}`}
        description={`Pixel desta pessoa na ${level}. Recebe os eventos da integração e, com o rastreio da plataforma ligado, os do checkout. Você vê só o ID e o final do token, e a pessoa também pode editar o dela.`}
        onClose={close}
      >
        <div className="space-y-6">
          {(['affiliate', 'coproducer'] as const)
            .filter((role) => roles.includes(role))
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
                  path={endpoints.pixels.person(
                    product,
                    productId,
                    personRef,
                    role,
                  )}
                  queryKey={[
                    'pixel-person',
                    user?.id,
                    product,
                    productId,
                    personRef,
                    role,
                  ]}
                  label={`${label} (${role === 'affiliate' ? 'afiliado' : 'coprodutor'})`}
                  onSaved={onChanged}
                />
              </section>
            ))}
        </div>
      </CoproductionDialogContent>
    </Dialog>
  );
}
