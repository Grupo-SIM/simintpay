'use client';

import { useRouter } from 'next/navigation';
import { ProductListing, productRoutes } from '../components/ProductListing';

export default function ProdutosPage() {
  const router = useRouter();
  return (
    <ProductListing
      onCreate={() => router.push(productRoutes.create)}
      onEdit={(id) => router.push(productRoutes.edit(id))}
    />
  );
}
