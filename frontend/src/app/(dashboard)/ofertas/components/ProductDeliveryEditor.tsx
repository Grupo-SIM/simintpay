'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { endpoints } from '@/services/api/endpoints';
import { useClienteApi } from '../../cliente/_shared';
import { unsafeUrlReason } from '../offer-form';
import {
  PRODUCTS_QUERY_KEY,
  formFromProduct,
  hasProductImage,
  productPayload,
  validateProductForm,
  type Product,
  type ProductForm,
} from '../products';
import { ProductAssetsSection } from './ProductAssetsSection';
import { ProductDeliveryFields } from './ProductDeliveryFields';

function EditorBody({
  product,
  offerCode,
  theme,
}: {
  product: Product;
  offerCode: string | null;
  theme: 'light' | 'dark';
}) {
  const api = useClienteApi();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ProductForm>(() => formFromProduct(product));
  const save = useMutation({
    mutationFn: () =>
      api.patch(
        endpoints.produtos.update(product.id),
        productPayload(form, true),
      ),
    onSuccess: () => {
      toast({ type: 'success', title: 'Entrega do produto salva' });
      void queryClient.invalidateQueries({ queryKey: [PRODUCTS_QUERY_KEY] });
    },
    onError: (error: Error) =>
      toast({
        type: 'error',
        title: 'Erro',
        description: error?.message || 'Não foi possível salvar o produto.',
      }),
  });
  function handleSave() {
    const problem = validateProductForm(form, unsafeUrlReason);
    if (problem) {
      toast({ type: 'error', title: 'Erro', description: problem });
      return;
    }
    save.mutate();
  }
  return (
    <div className="grid gap-4" data-testid="product-delivery">
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        E-mail, redirecionamento, PDFs e imagem são do produto e valem em todas
        as ofertas e funis em que ele é vendido. Um pedido com vários produtos
        recebe um único e-mail com todos os materiais.
      </p>
      <ProductDeliveryFields
        form={form}
        title={product.name}
        theme={theme}
        onChange={(changes) =>
          setForm((current) => ({ ...current, ...changes }))
        }
      />
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="cursor-pointer"
          disabled={save.isPending}
          onClick={handleSave}
        >
          {save.isPending ? 'Salvando...' : 'Salvar entrega do produto'}
        </Button>
      </div>
      <ProductAssetsSection
        productId={product.id}
        offerCode={offerCode}
        hasImage={hasProductImage(product)}
      />
    </div>
  );
}

/** Entrega (e-mail, redirect, PDFs e imagem) de um produto já existente, editada dentro da oferta. */
export function ProductDeliveryEditor({
  productId,
  offerCode,
  theme,
}: {
  productId: string;
  offerCode: string | null;
  theme: 'light' | 'dark';
}) {
  const api = useClienteApi();
  const query = useQuery({
    queryKey: [PRODUCTS_QUERY_KEY, 'detail', productId],
    queryFn: () => api.get<Product>(endpoints.produtos.detail(productId)),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (query.isError)
    return (
      <p role="alert" className="text-sm text-red-600">
        Não foi possível carregar o produto.{' '}
        <button
          type="button"
          className="cursor-pointer underline"
          onClick={() => void query.refetch()}
        >
          Tentar novamente
        </button>
      </p>
    );
  if (!query.data)
    return <p className="text-sm text-zinc-500">Carregando produto...</p>;
  return (
    <EditorBody product={query.data} offerCode={offerCode} theme={theme} />
  );
}
