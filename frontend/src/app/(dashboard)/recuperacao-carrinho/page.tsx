'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { useToast } from '@/components/ui/Toast';

type Message = {
  id: string;
  direction: 'OUTBOUND' | 'INBOUND';
  step: number | null;
  body: string;
  state: string;
  error: string | null;
  sentAt: string | null;
  receivedAt: string | null;
};

type Cart = {
  id: string;
  state: string;
  nextStep: number;
  nextStepAt: string | null;
  isControl: boolean;
  recoveryShareBps: number | null;
  endedReason: string | null;
  platformTag: string | null;
  createdAt: string;
  cart: {
    customerName: string | null;
    customerEmail: string | null;
    customerPhone: string;
    amountCents: number;
    step: string;
    contactedAt: string | null;
    recoveredAt: string | null;
  };
  messages: Message[];
};

type ListResponse = {
  data: Cart[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

type Report = {
  carts: number;
  contacted: number;
  replied: number;
  recovered: number;
  recoveredValue: number;
  recoveryShare: number;
  reversedShare: number;
};

const STATES = [
  { value: '', label: 'Todos' },
  { value: 'ACTIVE', label: 'Ativos' },
  { value: 'PAUSED', label: 'Pausados' },
  { value: 'CONVERTED', label: 'Convertidos' },
  { value: 'STOPPED', label: 'Encerrados' },
  { value: 'CONTROL', label: 'Controle' },
];

const STATE_LABEL: Record<string, string> = {
  ACTIVE: 'Ativo',
  WAITING: 'Aguardando',
  PAUSED: 'Pausado',
  CONVERTED: 'Convertido',
  STOPPED: 'Encerrado',
  CONTROL: 'Controle',
  EXPIRED: 'Expirado',
};

function makeApi() {
  return createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
}

function money(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export default function RecuperacaoCarrinhoPage() {
  const { toast } = useToast();
  const [state, setState] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ListResponse | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [selected, setSelected] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (state) params.set('state', state);
      if (search.trim()) params.set('search', search.trim());
      params.set('page', String(page));
      const res = await makeApi().get<ListResponse>(
        `/cart-recovery/carts?${params.toString()}`,
      );
      setList(res);
    } catch (err: unknown) {
      toast({
        type: 'error',
        title: 'Falha ao carregar carrinhos',
        description: (err as { message?: string })?.message,
      });
    } finally {
      setLoading(false);
    }
  }, [page, search, state, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    makeApi()
      .get<Report>('/cart-recovery/report')
      .then(setReport)
      .catch(() =>
        toast({ type: 'error', title: 'Falha ao carregar o relatório' }),
      );
  }, [toast]);

  const summary: [string, string][] = report
    ? [
        ['Carrinhos', String(report.carts)],
        ['Contatados', String(report.contacted)],
        ['Responderam', String(report.replied)],
        ['Recuperados', String(report.recovered)],
        ['Valor recuperado', money(report.recoveredValue * 100)],
        [
          'Coparticipação',
          money((report.recoveryShare - report.reversedShare) * 100),
        ],
      ]
    : [];

  function openDetail(cart: Cart) {
    setSelected(cart);
  }

  async function act(id: string, actionName: 'takeover' | 'close') {
    if (action) return;
    setAction(true);
    try {
      const updated = await makeApi().post<Cart>(
        `/cart-recovery/carts/${id}/${actionName}`,
        {},
      );
      setSelected(updated);
      await load();
      toast({
        type: 'success',
        title:
          actionName === 'takeover'
            ? 'Conversa assumida'
            : 'Sequência encerrada',
      });
    } catch (err: unknown) {
      toast({
        type: 'error',
        title: 'Falha ao atualizar',
        description: (err as { message?: string })?.message,
      });
    } finally {
      setAction(false);
    }
  }

  async function contact(id: string) {
    if (action) return;
    setAction(true);
    try {
      const res = await makeApi().post<{ waUrl: string; text: string }>(
        `/cart-recovery/carts/${id}/contact`,
        {},
      );
      window.open(res.waUrl, '_blank', 'noopener');
      await load();
      toast({ type: 'success', title: 'Link do WhatsApp aberto' });
    } catch (err: unknown) {
      toast({
        type: 'error',
        title: 'Falha ao abrir contato',
        description: (err as { message?: string })?.message,
      });
    } finally {
      setAction(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
          Recuperação de carrinho
        </h1>
        <p className="text-sm text-zinc-500">
          Carrinhos abandonados, mensagens enviadas e vendas recuperadas.
        </p>
      </div>
      {report && (
        <dl
          aria-label="Resumo da recuperação"
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6"
        >
          {summary.map(([label, value]) => (
            <div
              key={label}
              className="rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-white/10 dark:bg-white/5"
            >
              <dt className="text-xs text-zinc-500">{label}</dt>
              <dd className="mt-1 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {STATES.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              setState(option.value);
              setPage(1);
            }}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${
              state === option.value
                ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                : 'border-zinc-300 dark:border-white/20'
            }`}
          >
            {option.label}
          </button>
        ))}
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Buscar nome, e-mail ou telefone"
          className="ml-auto rounded border border-zinc-300 bg-transparent px-3 py-1 text-sm dark:border-white/20"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="overflow-x-auto rounded-2xl border border-zinc-200/80 bg-white dark:border-white/10 dark:bg-white/5">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-white/10">
              <tr>
                <th className="px-3 py-2">Comprador</th>
                <th className="px-3 py-2">Valor</th>
                <th className="px-3 py-2">Origem</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Mensagens</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center opacity-70">
                    Carregando…
                  </td>
                </tr>
              )}
              {!loading && list?.data.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center opacity-70">
                    Nenhum carrinho encontrado.
                  </td>
                </tr>
              )}
              {list?.data.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => openDetail(item)}
                  className={`cursor-pointer border-b border-zinc-100 last:border-0 hover:bg-zinc-50 dark:border-white/5 dark:hover:bg-white/5 ${
                    selected?.id === item.id
                      ? 'bg-violet-50 dark:bg-violet-500/10'
                      : ''
                  }`}
                >
                  <td className="px-3 py-2">
                    <div>{item.cart.customerName ?? '—'}</div>
                    <div className="text-xs text-zinc-500">
                      {item.cart.customerPhone}
                    </div>
                  </td>
                  <td className="px-3 py-2">{money(item.cart.amountCents)}</td>
                  <td className="px-3 py-2 text-xs">{item.cart.step}</td>
                  <td className="px-3 py-2 text-xs">
                    {STATE_LABEL[item.state] ?? item.state}
                    {item.isControl ? ' (controle)' : ''}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {
                      item.messages.filter((m) => m.direction === 'OUTBOUND')
                        .length
                    }
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list && list.meta.totalPages > 1 && (
            <div className="flex items-center justify-between px-3 py-2 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="cursor-pointer rounded border px-2 py-1 disabled:opacity-40"
              >
                Anterior
              </button>
              <span>
                Página {list.meta.page} de {list.meta.totalPages} (
                {list.meta.total} carrinhos)
              </span>
              <button
                type="button"
                disabled={page >= list.meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="cursor-pointer rounded border px-2 py-1 disabled:opacity-40"
              >
                Próxima
              </button>
            </div>
          )}
        </div>
        <aside className="rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-white/10 dark:bg-white/5">
          {!selected ? (
            <p className="text-sm text-zinc-500">
              Escolha um carrinho para ver o histórico e assumir a conversa.
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <h2 className="text-base font-semibold">
                  {selected.cart.customerName ?? 'Comprador'}
                </h2>
                <p className="text-xs text-zinc-500">
                  {selected.cart.customerEmail} · {selected.cart.customerPhone}
                </p>
                <p className="text-xs text-zinc-500">
                  {money(selected.cart.amountCents)} · {selected.cart.step} ·{' '}
                  {STATE_LABEL[selected.state] ?? selected.state}
                  {selected.recoveryShareBps != null
                    ? ` · coparticipação ${selected.recoveryShareBps / 100}%`
                    : ''}
                </p>
                {selected.endedReason && (
                  <p className="text-xs text-zinc-500">
                    Motivo: {selected.endedReason}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={action}
                  onClick={() => void contact(selected.id)}
                  className="cursor-pointer rounded border px-3 py-1 text-xs disabled:opacity-40"
                >
                  Entrar em contato
                </button>
                <button
                  type="button"
                  disabled={action}
                  onClick={() => void act(selected.id, 'takeover')}
                  className="cursor-pointer rounded border px-3 py-1 text-xs disabled:opacity-40"
                >
                  Assumir
                </button>
                <button
                  type="button"
                  disabled={action}
                  onClick={() => void act(selected.id, 'close')}
                  className="cursor-pointer rounded border px-3 py-1 text-xs disabled:opacity-40"
                >
                  Encerrar
                </button>
              </div>
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {selected.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`rounded-xl px-3 py-2 text-xs ${
                      message.direction === 'INBOUND'
                        ? 'bg-zinc-100 dark:bg-white/10'
                        : 'bg-violet-50 dark:bg-violet-500/10'
                    }`}
                  >
                    <div className="mb-1 flex justify-between text-[10px] uppercase opacity-60">
                      <span>
                        {message.direction === 'INBOUND'
                          ? 'Comprador'
                          : `Passo ${message.step ?? '—'}`}
                      </span>
                      <span>{message.state}</span>
                    </div>
                    <p className="whitespace-pre-wrap">{message.body}</p>
                    {message.error && (
                      <p className="mt-1 text-[10px] text-red-600">
                        {message.error}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
