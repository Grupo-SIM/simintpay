'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { endpoints } from '@/services/api/endpoints';
import {
  DebouncedInput as Input,
  ProductFormSection,
} from '../../cliente/components';
import {
  formatCurrencyFromNumber,
  formatCurrencyInput,
  parseCurrencyInput,
  useClienteApi,
} from '../../cliente/_shared';
import { OFFERS_QUERY_KEY } from '../offers';

type Cost = { name: string; amountCents: number };
type Row = { key: number; name: string; amount: string };

const MAX_COSTS = 20;
let nextKey = 0;
const toRow = (cost: Cost): Row => ({
  key: nextKey++,
  name: cost.name,
  amount: formatCurrencyFromNumber(cost.amountCents / 100),
});

/**
 * Custos fixos de cada venda (ex.: domínio ou servidor revendidos), descontados do líquido para
 * o lucro líquido. Valem para vendas criadas depois de salvar; o histórico mantém os anteriores.
 */
export function OfferCostsSection({
  offerId,
  theme,
}: {
  offerId: string | null;
  theme: 'light' | 'dark';
}) {
  const api = useClienteApi();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const queryKey = [OFFERS_QUERY_KEY, 'costs', offerId];
  const [rows, setRows] = useState<Row[] | null>(null);
  const stored = useQuery({
    queryKey,
    enabled: Boolean(offerId),
    queryFn: () =>
      api.get<{ costs: Cost[] }>(endpoints.ofertas.costs(offerId!)),
  });
  const save = useMutation({
    mutationFn: (costs: Cost[]) =>
      api.put<{ costs: Cost[] }>(endpoints.ofertas.costs(offerId!), {
        costs,
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data);
      setRows(null);
      toast({ type: 'success', title: 'Custos salvos' });
    },
    onError: (error) =>
      toast({
        type: 'error',
        title: 'Erro',
        description:
          error instanceof Error ? error.message : 'Falha ao salvar custos',
      }),
  });

  if (!offerId)
    return (
      <ProductFormSection title="Custos por venda">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Salve a oferta para cadastrar custos por venda.
        </p>
      </ProductFormSection>
    );

  const current = rows ?? (stored.data?.costs ?? []).map(toRow);
  const edit = (next: Row[]) => setRows(next);
  const update = (key: number, patch: Partial<Row>) =>
    edit(current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const submit = () => {
    const costs = current.map((row) => ({
      name: row.name.trim(),
      amountCents: Math.round(parseCurrencyInput(row.amount) * 100),
    }));
    if (costs.some((cost) => !cost.name)) {
      toast({
        type: 'error',
        title: 'Erro',
        description: 'Informe o nome de cada custo',
      });
      return;
    }
    save.mutate(costs);
  };

  return (
    <ProductFormSection
      title="Custos por venda"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={current.length >= MAX_COSTS}
          onClick={() =>
            edit([...current, { key: nextKey++, name: '', amount: '0,00' }])
          }
        >
          <Plus /> Adicionar custo
        </Button>
      }
    >
      <div className="grid gap-3">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Custos reais de cada venda (ex.: domínio, servidor) descontados do
          líquido para calcular o lucro. Valem para vendas criadas depois de
          salvar. A plataforma pode informar o custo real de uma venda com o
          mesmo nome para substituí-lo.
        </p>
        {stored.isPending ? (
          <p className="text-sm text-zinc-500">Carregando…</p>
        ) : (
          current.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-[1fr_160px_auto] items-end gap-3"
            >
              <Input
                label="Nome"
                theme={theme}
                variant="navbar"
                placeholder="Domínio .com.br"
                value={row.name}
                onChange={(name) => update(row.key, { name })}
              />
              <Input
                label="Valor"
                theme={theme}
                variant="navbar"
                prefix="R$"
                inputMode="decimal"
                value={row.amount}
                onChange={(value) =>
                  update(row.key, { amount: formatCurrencyInput(value) })
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remover ${row.name || 'custo'}`}
                onClick={() =>
                  edit(current.filter((other) => other.key !== row.key))
                }
              >
                <Trash2 />
              </Button>
            </div>
          ))
        )}
        {rows !== null && (
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRows(null)}
            >
              Descartar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={save.isPending}
              onClick={submit}
            >
              Salvar custos
            </Button>
          </div>
        )}
      </div>
    </ProductFormSection>
  );
}
