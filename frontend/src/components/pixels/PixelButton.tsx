'use client';

import { useState } from 'react';
import { Crosshair } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { PixelDialog, type PixelProduct } from './PixelDialog';

/** Abre o pixel Meta da plataforma ou da oferta (dono aprovado ou admin). */
export function PixelButton({
  product,
  productId,
  disabled = false,
  iconOnly = false,
}: {
  product: PixelProduct;
  productId: string;
  disabled?: boolean;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={
          iconOnly
            ? 'cursor-pointer disabled:cursor-not-allowed'
            : 'w-fit cursor-pointer disabled:cursor-not-allowed'
        }
        size={iconOnly ? 'icon-sm' : 'default'}
        aria-label={iconOnly ? 'Pixel Meta' : undefined}
        title={iconOnly ? 'Pixel Meta' : undefined}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Crosshair aria-hidden className="h-4 w-4" />
        {!iconOnly && 'Pixel'}
      </Button>
      {open && (
        <PixelDialog
          product={product}
          productId={productId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
