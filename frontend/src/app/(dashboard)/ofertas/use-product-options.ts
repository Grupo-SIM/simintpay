import { useQuery } from '@tanstack/react-query';
import { useCurrentUser } from '@/hooks/use-current-user';
import { endpoints } from '@/services/api/endpoints';
import { useClienteApi } from '../cliente/_shared';
import { PRODUCTS_QUERY_KEY, type ProductListResponse } from './products';

/** Produtos ativos do titular (até 100) para os seletores de produto existente. */
export function useProductOptions(ownerUserId?: string) {
  const api = useClienteApi();
  const { user } = useCurrentUser();
  return useQuery({
    queryKey: [PRODUCTS_QUERY_KEY, 'options', user?.id, ownerUserId],
    enabled: Boolean(user?.id),
    queryFn: async () =>
      (
        await api.get<ProductListResponse>(endpoints.produtos.list, {
          query: {
            page: 1,
            pageSize: 100,
            ...(ownerUserId ? { ownerUserId } : {}),
          },
        })
      ).data,
    staleTime: 15_000,
  });
}
