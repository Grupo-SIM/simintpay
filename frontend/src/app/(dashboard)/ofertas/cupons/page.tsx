'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Button } from '@/components/ui/Button';
import { ConfirmDeleteDialog } from '@/components/ui/ConfirmDeleteDialog';
import { Dropdown } from '@/components/ui/Dropdown';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useCurrentUser } from '@/hooks/use-current-user';
import { endpoints } from '@/services/api/endpoints';
import { ActionButton } from '@/app/(dashboard)/relatorio/components/ActionButton';
import { SingleDatePickerField } from '@/app/(dashboard)/admin/contas/_components/charges/SingleDatePickerField';
import { fmtBRL, useClienteApi } from '../../cliente/_shared';
import type { Offer } from '../offers';
import {
  OFFER_VOUCHERS_QUERY_KEY,
  discountLabel,
  discountTypeLabels,
  emptyVoucherForm,
  enumLabel,
  formToPayload,
  validateVoucherForm,
  voucherStatus,
  voucherStatusLabels,
  voucherToForm,
  type OfferVoucher,
  type OfferVoucherUsage,
  type VoucherDiscountType,
  type VoucherForm,
} from './offer-vouchers';

const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('pt-BR') : '—';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

export default function OfferVouchersPage() {
  const api = useClienteApi();
  const { user } = useCurrentUser();
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();
  const theme = resolvedTheme === 'dark' ? 'dark' : 'light';
  const enabled = Boolean(
    user && (!user.isClient || user.clientStatus === 'APPROVED'),
  );
  const [editing, setEditing] = useState<OfferVoucher | 'new' | null>(null);
  const [form, setForm] = useState<VoucherForm>(emptyVoucherForm);
  const [removing, setRemoving] = useState<OfferVoucher | null>(null);
  const [usageOf, setUsageOf] = useState<OfferVoucher | null>(null);

  const vouchers = useQuery({
    queryKey: [OFFER_VOUCHERS_QUERY_KEY, user?.id],
    enabled,
    queryFn: () => api.get<{ data: OfferVoucher[] }>(endpoints.vouchers.list),
    staleTime: 15_000,
  });
  const offers = useQuery({
    queryKey: [OFFER_VOUCHERS_QUERY_KEY, 'offers', user?.id],
    enabled: enabled && editing != null,
    queryFn: () => api.get<Offer[] | { data: Offer[] }>(endpoints.ofertas.list),
    staleTime: 60_000,
  });
  const offerList: Offer[] = Array.isArray(offers.data)
    ? offers.data
    : (offers.data?.data ?? []);
  const usages = useQuery({
    queryKey: [OFFER_VOUCHERS_QUERY_KEY, 'usages', usageOf?.id],
    enabled: usageOf != null,
    queryFn: () =>
      api.get<{ data: OfferVoucherUsage[] }>(
        endpoints.vouchers.usages(usageOf!.id),
      ),
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [OFFER_VOUCHERS_QUERY_KEY] });
  const onError = (error: unknown) =>
    toast({
      type: 'error',
      title: errorMessage(error, 'Não foi possível salvar o cupom.'),
    });

  const save = useMutation({
    mutationFn: () =>
      editing === 'new' || editing == null
        ? api.post(endpoints.vouchers.create, formToPayload(form, false))
        : api.put(
            endpoints.vouchers.update(editing.id),
            formToPayload(form, true),
          ),
    onSuccess: () => {
      toast({ type: 'success', title: 'Cupom salvo' });
      setEditing(null);
      void refresh();
    },
    onError,
  });
  const toggle = useMutation({
    mutationFn: (voucher: OfferVoucher) =>
      api.put(endpoints.vouchers.update(voucher.id), {
        isActive: !voucher.isActive,
      }),
    onSuccess: () => void refresh(),
    onError,
  });
  const remove = useMutation({
    mutationFn: (voucher: OfferVoucher) =>
      api.delete(endpoints.vouchers.remove(voucher.id)),
    onSuccess: () => {
      toast({ type: 'success', title: 'Cupom excluído' });
      setRemoving(null);
      void refresh();
    },
    onError: (error) => {
      setRemoving(null);
      toast({
        type: 'error',
        title: errorMessage(error, 'Não foi possível excluir o cupom.'),
      });
    },
  });

  const openEditor = (voucher: OfferVoucher | 'new') => {
    setForm(voucher === 'new' ? emptyVoucherForm : voucherToForm(voucher));
    setEditing(voucher);
  };
  const patch = (partial: Partial<VoucherForm>) =>
    setForm((current) => ({ ...current, ...partial }));
  const submit = () => {
    const problem = validateVoucherForm(form, editing !== 'new');
    if (problem) {
      toast({ type: 'error', title: problem });
      return;
    }
    save.mutate();
  };
  const toggleOffer = (code: string) =>
    patch({
      offerCodes: form.offerCodes.includes(code)
        ? form.offerCodes.filter((c) => c !== code)
        : [...form.offerCodes, code],
    });

  const columns: DataTableColumn<OfferVoucher>[] = [
    {
      key: 'code',
      header: 'Cupom',
      grow: true,
      className: 'text-left',
      headerClassName: 'text-left',
      render: (row) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-mono font-medium">{row.code}</span>
          {row.description && (
            <span className="truncate text-xs text-zinc-500">
              {row.description}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'discount',
      header: 'Desconto',
      defaultWidth: 150,
      render: (row) => (
        <span className="flex flex-col">
          <span>{discountLabel(row, fmtBRL)}</span>
          <span className="text-xs text-zinc-500">
            {enumLabel(discountTypeLabels, row.discountType)}
          </span>
        </span>
      ),
    },
    {
      key: 'offers',
      header: 'Ofertas',
      defaultWidth: 130,
      render: (row) =>
        row.allowedLinkCodes.length
          ? `${row.allowedLinkCodes.length} selecionada(s)`
          : 'Todas',
    },
    {
      key: 'usage',
      header: 'Usos',
      defaultWidth: 100,
      render: (row) =>
        row.maxUsage != null
          ? `${row.usageCount} / ${row.maxUsage}`
          : row.usageCount,
    },
    {
      key: 'validity',
      header: 'Validade',
      defaultWidth: 190,
      render: (row) =>
        row.validFrom || row.validUntil
          ? `${date(row.validFrom)} a ${date(row.validUntil)}`
          : 'Sem prazo',
    },
    {
      key: 'status',
      header: 'Status',
      defaultWidth: 110,
      render: (row) => enumLabel(voucherStatusLabels, voucherStatus(row)),
    },
    {
      key: 'active',
      header: 'Ativo',
      defaultWidth: 80,
      render: (row) => (
        <FormSwitch
          aria-label={`Ativar ou desativar o cupom ${row.code}`}
          checked={row.isActive}
          onChange={() => toggle.mutate(row)}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Ações',
      defaultWidth: 140,
      render: (row) => (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            className="cursor-pointer"
            aria-label="Usos"
            title="Usos"
            onClick={() => setUsageOf(row)}
          >
            <History aria-hidden className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            className="cursor-pointer"
            aria-label="Editar"
            title="Editar"
            onClick={() => openEditor(row)}
          >
            <Pencil aria-hidden className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            className="cursor-pointer"
            aria-label="Excluir"
            title="Excluir"
            onClick={() => setRemoving(row)}
          >
            <Trash2 aria-hidden className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  const isNew = editing === 'new';
  const rows = vouchers.data?.data ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className="text-xl font-semibold">Cupons das ofertas</h1>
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
            data-testid="voucher-create"
            onClick={() => openEditor('new')}
          >
            <Plus className="h-4 w-4" />
            Criar cupom
          </ActionButton>
        </div>
      </div>
      {!vouchers.isPending && vouchers.isError ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 p-6 dark:border-red-500/30"
        >
          <p className="mb-4">Não foi possível carregar os cupons.</p>
          <ActionButton
            className="cursor-pointer"
            onClick={() => void vouchers.refetch()}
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
          loading={vouchers.isPending}
          page={1}
          pageSize={Math.max(rows.length, 1)}
          total={rows.length}
          onPageChange={() => {}}
          minWidth="min-w-[1100px]"
          emptyTitle="Nenhum cupom criado"
        />
      )}

      <Modal
        open={editing != null}
        title={isNew ? 'Criar cupom' : 'Editar cupom'}
        onClose={() => !save.isPending && setEditing(null)}
        maxWidth="max-w-2xl"
        footer={
          <>
            <ActionButton
              className="cursor-pointer"
              disabled={save.isPending}
              onClick={() => setEditing(null)}
            >
              Cancelar
            </ActionButton>
            <ActionButton
              variant="primary"
              className="cursor-pointer"
              data-testid="voucher-save"
              disabled={save.isPending}
              onClick={submit}
            >
              {save.isPending ? 'Salvando...' : 'Salvar'}
            </ActionButton>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Código"
            name="voucher-code"
            placeholder="BEMVINDO10"
            theme={theme}
            disabled={!isNew}
            value={form.code}
            onChange={(code) => patch({ code: code.toUpperCase() })}
          />
          <Input
            label="Descrição (opcional)"
            name="voucher-description"
            theme={theme}
            value={form.description}
            onChange={(description) => patch({ description })}
          />
          <Dropdown
            label="Tipo de desconto"
            portal
            theme={theme}
            value={form.discountType}
            options={(['PERCENTAGE', 'FIXED'] as const).map((value) => ({
              value,
              label: discountTypeLabels[value],
            }))}
            onChange={(value) =>
              patch({ discountType: value as VoucherDiscountType })
            }
          />
          <Input
            label={
              form.discountType === 'PERCENTAGE'
                ? 'Desconto (%)'
                : 'Desconto (R$)'
            }
            name="voucher-value"
            inputMode="decimal"
            theme={theme}
            value={form.discountValue}
            onChange={(discountValue) => patch({ discountValue })}
          />
          <Input
            label="Limite de usos (opcional)"
            name="voucher-max-usage"
            inputMode="numeric"
            theme={theme}
            value={form.maxUsage}
            onChange={(maxUsage) => patch({ maxUsage })}
          />
          <Input
            label="Desconto máximo em R$ (opcional)"
            name="voucher-max-discount"
            inputMode="decimal"
            theme={theme}
            value={form.maxDiscountValue}
            onChange={(maxDiscountValue) => patch({ maxDiscountValue })}
          />
          <Input
            label="Valor mínimo do pedido em R$ (opcional)"
            name="voucher-min-order"
            inputMode="decimal"
            theme={theme}
            value={form.minOrderValue}
            onChange={(minOrderValue) => patch({ minOrderValue })}
          />
          <div />
          <SingleDatePickerField
            label="Válido a partir de"
            theme={theme}
            value={form.validFrom}
            onChange={(validFrom) => patch({ validFrom })}
          />
          <SingleDatePickerField
            label="Válido até"
            theme={theme}
            value={form.validUntil}
            onChange={(validUntil) => patch({ validUntil })}
          />
        </div>
        <fieldset className="mt-4">
          <legend className="mb-2 text-sm font-medium">
            Ofertas (nenhuma marcada vale para todas)
          </legend>
          {offers.isPending ? (
            <p className="text-sm text-zinc-500">Carregando ofertas...</p>
          ) : offerList.length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhuma oferta encontrada.</p>
          ) : (
            <ul className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
              {offerList.map((offer) => (
                <li key={offer.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <FormSwitch
                      aria-label={`Aplicar a ${offer.name}`}
                      checked={form.offerCodes.includes(offer.code)}
                      onChange={() => toggleOffer(offer.code)}
                    />
                    <span className="truncate">{offer.name}</span>
                    <span className="text-xs text-zinc-500">{offer.code}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      </Modal>

      <Modal
        open={usageOf != null}
        title={usageOf ? `Usos do cupom ${usageOf.code}` : 'Usos'}
        onClose={() => setUsageOf(null)}
        maxWidth="max-w-2xl"
      >
        {usages.isPending ? (
          <p className="text-sm text-zinc-500">Carregando usos...</p>
        ) : usages.isError ? (
          <p role="alert">Não foi possível carregar os usos.</p>
        ) : (usages.data?.data.length ?? 0) === 0 ? (
          <p className="text-sm text-zinc-500">
            Este cupom ainda não foi usado.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500">
                <th className="py-1">Data</th>
                <th>Cliente</th>
                <th className="text-right">Original</th>
                <th className="text-right">Desconto</th>
                <th className="text-right">Final</th>
              </tr>
            </thead>
            <tbody>
              {usages.data?.data.map((usage) => (
                <tr
                  key={usage.id}
                  className="border-t border-zinc-200/60 dark:border-white/10"
                >
                  <td className="py-1">{date(usage.createdAt)}</td>
                  <td className="max-w-[200px] truncate">
                    {usage.customerEmail}
                  </td>
                  <td className="text-right">{fmtBRL(usage.originalAmount)}</td>
                  <td className="text-right">{fmtBRL(usage.discountAmount)}</td>
                  <td className="text-right">{fmtBRL(usage.finalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>

      <ConfirmDeleteDialog
        open={removing != null}
        title="Excluir cupom"
        description={
          removing
            ? `Excluir o cupom ${removing.code}? O histórico de usos também será apagado.`
            : ''
        }
        loading={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </div>
  );
}
