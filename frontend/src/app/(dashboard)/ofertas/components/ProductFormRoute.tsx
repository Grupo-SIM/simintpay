'use client';

import { useRouter } from 'next/navigation';
import { ProductFormScreen } from './ProductFormScreen';
import { productRoutes } from './ProductListing';

/** Tela de criar/editar produto; ao criar, abre a edição para anexar PDFs e imagem. */
export function ProductFormRoute({ editId }: { editId: string | null }) {
  const router = useRouter();
  return (
    <ProductFormScreen
      editId={editId}
      listHref={productRoutes.list}
      onSaved={(id, { created }) =>
        router.push(created ? productRoutes.edit(id) : productRoutes.list)
      }
    />
  );
}
