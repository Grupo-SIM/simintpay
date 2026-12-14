'use client';

import { useState } from 'react';
import { useTheme } from 'next-themes';
import { AlertCircle, CheckCircle2, DollarSign, Send } from 'lucide-react';

import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Loading';
import { useToast } from '@/components/ui/Toast';
import { useSaquesSummary } from '@/features/saques/hooks/use-saques';
import {
  useCreateTransferencia,
  useResolveTransferRecipient,
} from '@/features/saques/hooks/use-transferencias';
import { formatBRL } from '@/features/saques/utils/saques-format';
import { ActionButton } from '../relatorio/components/ActionButton';

const parseValor = (raw: string) =>
  parseFloat(raw.replace(/\./g, '').replace(',', '.'));

const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

export default function TransferenciasPage() {
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const fieldTheme: 'light' | 'dark' =
    resolvedTheme === 'dark' ? 'dark' : 'light';
  const fieldVariant = fieldTheme === 'dark' ? 'navbar' : 'default';

  const { data: summary, isLoading: summaryLoading } = useSaquesSummary();
  const resolveRecipient = useResolveTransferRecipient();
  const transfer = useCreateTransferencia();

  const [destinatario, setDestinatario] = useState('');
  const [verified, setVerified] = useState<{
    destinatario: string;
    nome: string;
  } | null>(null);
  const [valor, setValor] = useState('');
  const [descricao, setDescricao] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const available = summary?.availableBalance ?? 0;
  const parsed = parseValor(valor);
  // Derivado a cada digitação: o erro aparece na hora e bloqueia o envio.
  const insufficient =
    !summaryLoading &&
    parsed > 0 &&
    Math.round(parsed * 100) > Math.round(available * 100);
  const liveError = insufficient
    ? `Saldo insuficiente. Seu saldo disponível é ${formatBRL(available)}.`
    : null;
  const recipientConfirmed =
    verified !== null && verified.destinatario === destinatario.trim();
  const busy = resolveRecipient.isPending || transfer.isPending;

  function handleDestinatarioChange(next: string) {
    setDestinatario(next);
    setFormError(null);
    // Qualquer alteração invalida a confirmação anterior.
    if (verified && verified.destinatario !== next.trim()) setVerified(null);
  }

  function handleVerify() {
    const target = destinatario.trim();
    if (!target) {
      setFormError('Informe o e-mail, CPF ou CNPJ do destinatário.');
      return;
    }
    setFormError(null);
    resolveRecipient.mutate(target, {
      onSuccess: (res) => setVerified({ destinatario: target, nome: res.nome }),
      onError: (err) => {
        setVerified(null);
        setFormError(errorMessage(err, 'Conta de destino não encontrada.'));
      },
    });
  }

  function handleSubmit() {
    setFormError(null);
    if (!recipientConfirmed) {
      setFormError('Confirme o destinatário antes de transferir.');
      return;
    }
    if (isNaN(parsed) || parsed <= 0) {
      setFormError('Informe um valor válido.');
      return;
    }
    if (summary && parsed > available) {
      setFormError(
        `Saldo insuficiente. Seu saldo disponível é ${formatBRL(available)}.`,
      );
      return;
    }
    transfer.mutate(
      {
        destinatario: destinatario.trim(),
        valor: parsed,
        descricao: descricao.trim() || undefined,
      },
      {
        onSuccess: (res) => {
          toast({
            type: 'success',
            title: 'Transferência realizada!',
            description: `${formatBRL(res.data.valor)} enviados para ${res.data.destinatario ?? 'o destinatário'}.`,
          });
          setDestinatario('');
          setVerified(null);
          setValor('');
          setDescricao('');
        },
        onError: (err) =>
          setFormError(
            errorMessage(err, 'Erro ao transferir. Tente novamente.'),
          ),
      },
    );
  }

  const card =
    'rounded-3xl border border-white/40 bg-white/70 shadow-[0_16px_44px_-24px_rgba(15,23,42,0.45)] backdrop-blur-xl dark:border-white/10 dark:bg-white/5';
  const amount = parsed > 0 ? parsed : 0;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Transferências</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Envie saldo para outra conta SimIntPay, sem taxa
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className={`${card} flex flex-col gap-5 p-5 sm:p-6`}
        >
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <Input
                  label="Destinatário (e-mail, CPF ou CNPJ)"
                  type="text"
                  placeholder="email@exemplo.com ou 000.000.000-00"
                  value={destinatario}
                  onChange={handleDestinatarioChange}
                  theme={fieldTheme}
                  variant={fieldVariant}
                  disabled={busy}
                />
              </div>
              <ActionButton
                type="button"
                onClick={handleVerify}
                disabled={busy || recipientConfirmed || !destinatario.trim()}
                className="shrink-0"
              >
                {resolveRecipient.isPending
                  ? 'Verificando...'
                  : 'Verificar conta'}
              </ActionButton>
            </div>
            {recipientConfirmed ? (
              <div className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                {verified.nome}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Input
                label="Valor"
                type="text"
                inputMode="numeric"
                placeholder="0,00"
                value={valor}
                onChange={(v) => {
                  setValor(v);
                  setFormError(null);
                }}
                prefix="R$"
                mask="currency"
                theme={fieldTheme}
                variant={fieldVariant}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() =>
                  setValor(
                    available.toLocaleString('pt-BR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }),
                  )
                }
                disabled={busy || available <= 0}
                className="self-end text-xs font-semibold text-violet-600 hover:text-violet-500 disabled:opacity-50 dark:text-violet-400"
              >
                Usar saldo total
              </button>
            </div>
            <Input
              label="Descrição (opcional)"
              type="text"
              maxLength={140}
              value={descricao}
              onChange={setDescricao}
              theme={fieldTheme}
              variant={fieldVariant}
              disabled={busy}
            />
          </div>

          {(liveError ?? formError) ? (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2.5">
              <AlertCircle size={15} className="mt-0.5 shrink-0 text-red-400" />
              <p className="text-sm text-red-400">{liveError ?? formError}</p>
            </div>
          ) : null}

          <ActionButton
            type="submit"
            variant="primary"
            disabled={
              busy || !recipientConfirmed || !(parsed > 0) || insufficient
            }
            className="self-end sm:min-w-48"
          >
            <Send className="h-4 w-4" />
            {transfer.isPending ? 'Transferindo...' : 'Transferir'}
          </ActionButton>
        </form>

        <div className="flex flex-col gap-4">
          <div className={`${card} flex items-center gap-4 p-4`}>
            <div className="rounded-xl bg-emerald-100 p-3 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-500">
              <DollarSign className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Saldo disponível
              </p>
              <p className="text-2xl font-bold">
                {summaryLoading ? <Spinner /> : formatBRL(available)}
              </p>
            </div>
          </div>

          <div className={`${card} flex flex-col gap-3 p-4 text-sm`}>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Resumo
            </p>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500 dark:text-zinc-400">Para</span>
              <span className="truncate font-medium">
                {recipientConfirmed ? verified.nome : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500 dark:text-zinc-400">Valor</span>
              <span className="font-medium">{formatBRL(amount)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500 dark:text-zinc-400">Taxa</span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                {formatBRL(0)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-zinc-200 pt-3 dark:border-white/10">
              <span className="font-semibold">Total debitado</span>
              <span className="font-bold">{formatBRL(amount)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
