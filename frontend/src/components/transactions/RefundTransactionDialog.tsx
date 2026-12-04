'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';

import { ActionButton } from '@/app/(dashboard)/relatorio/components/ActionButton';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { refundTransacao } from '@/features/transacoes/services/transacoes.service';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';

type Props = {
  transactionId: string;
  /** Saldo estornável em reais (decimal como string). */
  remainingAmount: number;
  onRefunded: () => void;
};

const brl = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Estorno total ou parcial na adquirente; só aparece para administradores. */
export function RefundTransactionDialog({
  transactionId,
  remainingAmount,
  onRefunded,
}: Props) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [partial, setPartial] = useState(false);
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const parsed = Number(value.replace(/\./g, '').replace(',', '.'));
  const amount = partial ? Math.round(parsed * 100) / 100 : remainingAmount;
  const invalid =
    !Number.isFinite(amount) || amount <= 0 || amount > remainingAmount;

  async function submit() {
    setSubmitting(true);
    try {
      const api = createApiClient({
        baseUrl: getDefaultApiBaseUrl(),
        getToken: () => localStorage.getItem('access_token'),
      });
      await refundTransacao(api, transactionId, {
        amount: partial ? amount : undefined,
        reason: reason.trim() || undefined,
      });
      toast({
        type: 'success',
        title: 'Estorno solicitado',
        description:
          'A adquirente processou o pedido. O saldo é atualizado quando ela confirmar.',
      });
      setOpen(false);
      onRefunded();
    } catch (err) {
      toast({
        type: 'error',
        title: 'Não foi possível estornar',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <ActionButton variant="danger" onClick={() => setOpen(true)}>
        <RotateCcw className="h-4 w-4" />
        Estornar na adquirente
      </ActionButton>
      <Modal
        open={open}
        title="Estornar transação"
        onClose={() => (submitting ? undefined : setOpen(false))}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={submitting || invalid}
              onClick={submit}
            >
              {submitting ? 'Estornando…' : `Estornar ${brl(amount || 0)}`}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4 text-sm">
          <p>
            O valor é devolvido ao comprador pela adquirente e não pode ser
            desfeito. Saldo estornável: <b>{brl(remainingAmount)}</b>.
          </p>
          <div className="flex gap-2">
            <Button
              variant={partial ? 'outline' : 'default'}
              size="sm"
              onClick={() => setPartial(false)}
            >
              Total
            </Button>
            <Button
              variant={partial ? 'default' : 'outline'}
              size="sm"
              onClick={() => setPartial(true)}
            >
              Parcial
            </Button>
          </div>
          {partial && (
            <Input
              label="Valor a estornar (R$)"
              inputMode="decimal"
              placeholder="0,00"
              value={value}
              onChange={setValue}
              error={
                value && invalid
                  ? `Informe um valor entre R$ 0,01 e ${brl(remainingAmount)}`
                  : undefined
              }
            />
          )}
          <Input
            label="Motivo (opcional)"
            maxLength={200}
            value={reason}
            onChange={setReason}
          />
        </div>
      </Modal>
    </>
  );
}
