'use client';

import { useState } from 'react';
import { useTheme } from 'next-themes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useCurrentUser } from '@/hooks/use-current-user';
import { endpoints } from '@/services/api/endpoints';
import {
  DebouncedInput as Input,
  ProductEditState,
  ProductFormActions,
  ProductFormLayout,
  ProductFormSection,
} from '../../cliente/components';
import {
  formatCurrencyFromNumber,
  parseCurrencyInput,
  useClienteApi,
} from '../../cliente/_shared';
import { unsafeUrlReason } from '../offer-form';
import {
  PRODUCTS_QUERY_KEY,
  emptyProductForm,
  formFromProduct,
  hasProductImage,
  productPayload,
  validateProductForm,
  type Product,
  type ProductForm,
} from '../products';
import { ProductAssetsSection } from './ProductAssetsSection';
import { ProductDeliveryFields } from './ProductDeliveryFields';

function FormBody({
  product,
  listHref,
  onSaved,
}: {
  product: Product | null;
  listHref: string;
  onSaved: (id: string, opts: { created: boolean }) => void;
}) {
  const api = useClienteApi();
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();
  const theme: 'light' | 'dark' = resolvedTheme === 'dark' ? 'dark' : 'light';
  const id = product?.id ?? null;
  const [form, setForm] = useState<ProductForm>(() =>
    product ? formFromProduct(product) : emptyProductForm(),
  );
  const patch = (changes: Partial<ProductForm>) =>
    setForm((current) => ({ ...current, ...changes }));
  const fail = (description: string) =>
    toast({ type: 'error', title: 'Erro', description });

  const save = useMutation({
    mutationFn: async () => {
      if (id) {
        await api.patch(
          endpoints.produtos.update(id),
          productPayload(form, true),
        );
        return id;
      }
      const created = await api.post<Product>(
        endpoints.produtos.create,
        productPayload(form, false),
      );
      return created.id;
    },
    onSuccess: (savedId) => {
      toast({
        type: 'success',
        title: id ? 'Produto atualizado' : 'Produto criado',
        description: id
          ? 'Alterações salvas com sucesso.'
          : 'Agora você pode anexar PDFs e a imagem.',
      });
      void queryClient.invalidateQueries({ queryKey: [PRODUCTS_QUERY_KEY] });
      onSaved(savedId, { created: !id });
    },
    onError: (error: Error) =>
      fail(error?.message || 'Não foi possível salvar o produto.'),
  });

  function handleSave() {
    if (save.isPending) return;
    const problem = validateProductForm(form, unsafeUrlReason);
    if (problem) return fail(problem);
    save.mutate();
  }

  return (
    <ProductFormLayout
      path={listHref}
      listTitle="Produtos"
      title={id ? 'Editar produto' : 'Criar produto'}
    >
      <ProductFormSection title="Básico">
        <div className="grid gap-4">
          <Input
            label="Nome do produto"
            required
            theme={theme}
            variant="navbar"
            placeholder="Ex: Mentoria individual"
            maxLength={120}
            value={form.name}
            onChange={(name) => patch({ name })}
          />
          <Input
            label="Preço padrão"
            required
            theme={theme}
            variant="navbar"
            prefix="R$"
            placeholder="0,00"
            inputMode="decimal"
            value={
              form.amountCents
                ? formatCurrencyFromNumber(form.amountCents / 100)
                : ''
            }
            onChange={(value) =>
              patch({
                amountCents: Math.round(parseCurrencyInput(value) * 100),
              })
            }
          />
          <p className="-mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            Quando o produto entra numa oferta ou funil, este é o preço inicial
            e o total da oferta é a soma dos preços. Dá para alterar o preço em
            cada oferta ou funil sem mudar o produto.
          </p>
          <Input
            label="Descrição"
            theme={theme}
            variant="navbar"
            placeholder="Breve descrição do produto"
            value={form.description}
            onChange={(description) => patch({ description })}
          />
        </div>
        {product && (
          <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">
            Em {product.offersCount} oferta
            {product.offersCount === 1 ? '' : 's'} e {product.funnelCount} funil
            {product.funnelCount === 1 ? '' : 's'}.
          </p>
        )}
      </ProductFormSection>

      <ProductFormSection title="Entrega">
        <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
          Enviada após o pagamento. Um pedido com vários produtos recebe um
          único e-mail com todos os materiais.
        </p>
        <ProductDeliveryFields
          form={form}
          title={form.name}
          theme={theme}
          onChange={patch}
        />
        <div className="mt-5">
          <ProductAssetsSection
            productId={id}
            hasImage={product ? hasProductImage(product) : false}
          />
        </div>
      </ProductFormSection>

      <ProductFormActions
        path={listHref}
        pending={save.isPending}
        ready
        onSave={handleSave}
      />
    </ProductFormLayout>
  );
}

/** Criação/edição de produto: busca o produto (edição) e só então monta o estado local. */
export function ProductFormScreen({
  editId,
  listHref,
  onSaved,
}: {
  editId: string | null;
  listHref: string;
  onSaved: (id: string, opts: { created: boolean }) => void;
}) {
  const api = useClienteApi();
  const { user } = useCurrentUser();
  const query = useQuery({
    queryKey: [PRODUCTS_QUERY_KEY, 'detail', editId],
    enabled: Boolean(editId && user?.id),
    queryFn: () => api.get<Product>(endpoints.produtos.detail(editId!)),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (editId && !query.data)
    return (
      <ProductEditState
        loading={query.isPending}
        retry={() => void query.refetch()}
      />
    );
  return (
    <FormBody
      key={editId ?? 'new'}
      product={query.data ?? null}
      listHref={listHref}
      onSaved={onSaved}
    />
  );
}
