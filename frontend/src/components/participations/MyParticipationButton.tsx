'use client';

import { useState } from 'react';
import { Users } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { AffiliateProduct } from '@/features/affiliates/types';
import { MyParticipationDialog } from './MyParticipationDialog';

/** Participação de quem não é dono: percentuais e links de afiliado, somente leitura. */
export function MyParticipationButton({
  product,
  productId,
}: {
  product: AffiliateProduct;
  productId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="w-fit cursor-pointer"
        onClick={() => setOpen(true)}
      >
        <Users aria-hidden className="h-4 w-4" />
        Participações
      </Button>
      {open && (
        <MyParticipationDialog
          product={product}
          productId={productId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
