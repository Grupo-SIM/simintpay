'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowLeft, Check, Pencil, Plus, Power, RefreshCw } from 'lucide-react';
import { useTheme } from 'next-themes';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Button } from '@/components/ui/Button';
import { ConfirmActionButton } from '@/components/ui/ConfirmActionButton';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDebouncedInput } from '@/hooks/use-debounced-input';
import { endpoints } from '@/services/api/endpoints';
import { ActionButton } from '@/app/(dashboard)/relatorio/components/ActionButton';
import { useClienteApi } from '../../cliente/_shared';
import {
  PRODUCTS_QUERY_KEY,
  PRODUCT_PAGE_SIZE,
  hasProductImage,
  type Product,
  type ProductListResponse,
} from '../products';

export const productRoutes = {
  list: '/ofertas/produtos',
  create: '/ofertas/produtos/criar',
  edit: (id: string) => `/ofertas/produtos/${encodeURIComponent(id)}/editar`,
};

/** Listagem de produtos do titular, com busca, paginação e quantas ofertas/funis usam cada um. */
export function ProductListing({
  onCreate,
  onEdit,
}: {
  onCreate: () => void;
  onEdit: (id: string) => void;
}) {
  const api = useClienteApi();
  const { user } = useCurrentUser();
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();
  const theme = resolvedTheme === 'dark' ? 'dark' : 'light';
  const [filters, setFilters] = useState({
    search: '',
    includeInactive: false,
    page: 1,
  });
  const [search, setSearch] = useDebouncedInput(filters.search, (value) =>
    setFilters((current) => ({ ...current, search: value, page: 1 })),
  );
  const apiQuery = {
    page: filters.page,
    pageSize: PRODUCT_PAGE_SIZE,
    ...(filters.search.trim() ? { search: filters.search.trim() } : {}),
    ...(filters.includeInactive ? { includeInactive: 'true' } : {}),
  };
  const query = useQuery({
    queryKey: [PRODUCTS_QUERY_KEY, 'list', user?.id, apiQuery],
    enabled: Boolean(
      user && (!user.isClient || user.clientStatus === 'APPROVED'),
    ),
    queryFn: () =>
      api.get<ProductListResponse>(endpoints.produtos.list, {
        query: apiQuery,
      }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
  const toggle = useMutation({
    mutationFn: (product: Product) =>
      product.isActive
        ? api.delete(endpoints.produtos.deactivate(product.id))
        : api.patch(endpoints.produtos.update(product.id), { isActive: true }),
    onSuccess: (_response, product) => {
      toast({
        type: 'success',
        title: product.isActive ? 'Produto desativado' : 'Produto ativado',
      });
      void queryClient.invalidateQueries({ queryKey: [PRODUCTS_QUERY_KEY] });
    },
    onError: (error: Error) =>
      toast({
        type: 'error',
        title: error?.message || 'Não foi possível alterar o status.',
      }),
  });
  const rows = query.data?.data ?? [];

  const columns: DataTableColumn<Product>[] = [
    {
      key: 'name',
      header: 'Nome',
      grow: true,
      className: 'text-left',
      headerClassName: 'text-left',
      render: (row) => (
        <span className="flex flex-col">
          <span className="font-medium">{row.name}</span>
          {row.description && (
            <span className="truncate text-xs text-zinc-500">
              {row.description}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'offers',
      header: 'Ofertas',
      defaultWidth: 100,
      render: (row) => row.offersCount,
    },
    {
      key: 'funnels',
      header: 'Funis',
      defaultWidth: 100,
      render: (row) => row.funnelCount,
    },
    {
      key: 'files',
      header: 'PDFs',
      defaultWidth: 90,
      render: (row) => row.fileCount,
    },
    {
      key: 'image',
      header: 'Imagem',
      defaultWidth: 100,
      render: (row) => (hasProductImage(row) ? 'Sim' : 'Não'),
    },
    {
      key: 'status',
      header: 'Status',
      defaultWidth: 110,
      render: (row) => (row.isActive ? 'Ativo' : 'Inativo'),
    },
    {
      key: 'actions',
      header: 'Ações',
      defaultWidth: 130,
      render: (row) => (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            className="cursor-pointer"
            aria-label="Editar"
            title="Editar"
            onClick={() => onEdit(row.id)}
          >
            <Pencil aria-hidden className="h-4 w-4" />
          </Button>
          {row.isActive ? (
            <ConfirmActionButton
              variant="outline"
              size="icon-sm"
              disabled={toggle.isPending}
              className="cursor-pointer disabled:cursor-not-allowed"
              label="Desativar"
              confirmation="Desativar este produto? Confirme em até 3 segundos."
              confirmContent={<Check aria-hidden className="h-4 w-4" />}
              onConfirm={() => toggle.mutate(row)}
            >
              <Power aria-hidden className="h-4 w-4" />
            </ConfirmActionButton>
          ) : (
            <Button
              variant="outline"
              size="icon-sm"
              className="cursor-pointer disabled:cursor-not-allowed"
              disabled={toggle.isPending}
              aria-label="Ativar"
              title="Ativar"
              onClick={() => toggle.mutate(row)}
            >
              <Power aria-hidden className="h-4 w-4" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className="text-xl font-semibold">Produtos</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/ofertas">
            <ActionButton className="cursor-pointer">
              <ArrowLeft className="h-4 w-4" />
              Ofertas
            </ActionButton>
          </Link>
          <ActionButton
            variant="primary"
            className="cursor-pointer"
            data-testid="product-create"
            onClick={onCreate}
          >
            <Plus className="h-4 w-4" />
            Criar produto
          </ActionButton>
        </div>
      </div>
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        Produtos são o que o comprador recebe (e-mail, PDFs e imagem). Uma
        oferta vende um ou mais produtos, e o mesmo produto pode estar em várias
        ofertas e funis.
      </p>
      <div className="grid items-end gap-4 rounded-2xl border border-white/40 bg-zinc-50/50 p-4 shadow-sm dark:border-white/10 dark:bg-white/5 sm:grid-cols-2">
        <Input
          label="Nome"
          name="product-search"
          placeholder="Ex: Mentoria"
          theme={theme}
          value={search}
          onChange={setSearch}
        />
        <div className="flex items-center justify-between gap-3 pb-2">
          <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Mostrar desativados
          </span>
          <FormSwitch
            aria-label="Mostrar desativados"
            checked={filters.includeInactive}
            onChange={(includeInactive) =>
              setFilters((current) => ({
                ...current,
                includeInactive,
                page: 1,
              }))
            }
          />
        </div>
      </div>
      {!query.isPending && query.isError ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 p-6 dark:border-red-500/30"
        >
          <p className="mb-4">Não foi possível carregar os produtos.</p>
          <ActionButton
            className="cursor-pointer"
            onClick={() => void query.refetch()}
          >
            <RefreshCw className="h-4 w-4" />
            Tentar novamente
          </ActionButton>
        </div>
      ) : (
        <DataTable
          getRowId={(row) => row.id}
          columns={columns}
          rows={rows}
          loading={query.isPending}
          page={filters.page}
          pageSize={query.data?.meta.pageSize ?? PRODUCT_PAGE_SIZE}
          total={query.data?.meta.total ?? 0}
          onPageChange={(page) =>
            setFilters((current) => ({ ...current, page }))
          }
          minWidth="min-w-[860px]"
          emptyTitle="Nenhum produto encontrado"
        />
      )}
    </div>
  );
}
