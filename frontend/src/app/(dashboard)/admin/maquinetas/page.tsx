'use client';

import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  History,
  Link2,
  Plus,
  Undo2,
} from 'lucide-react';
import { useTheme } from 'next-themes';

import { Button } from '@/components/ui/Button';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { IconAction } from '@/components/ui/IconAction';
import { Dropdown } from '@/components/ui/Dropdown';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { PlatformSelect } from '@/components/product-platforms/PlatformSelect';
import { useDebouncedInput } from '@/hooks/use-debounced-input';
import {
  usePlatformMachineActions,
  usePlatformMachineEvents,
  usePlatformMachines,
} from '@/features/maquinetas/hooks/use-machine-registry';
import type {
  MachineEventType,
  MachineStatus,
  PlatformMachine,
} from '@/features/maquinetas/types/maquinetas.types';

// Labels follow the surrounding pages (fixed pt-BR); raw enum values are never shown.
const STATUS_LABELS: Record<MachineStatus, string> = {
  AVAILABLE: 'Em estoque',
  ASSIGNED: 'Atribuída',
  RETIRED: 'Aposentada',
};

const EVENT_LABELS: Record<MachineEventType, string> = {
  CREATED: 'Cadastrada',
  ASSIGNED: 'Atribuída',
  REASSIGNED: 'Reatribuída',
  RELEASED: 'Devolvida ao estoque',
  RETIRED: 'Aposentada',
  BACKFILL: 'Importada da configuração',
};

const STATUS_STYLES: Record<MachineStatus, string> = {
  AVAILABLE:
    'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  ASSIGNED:
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  RETIRED: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
};

const statusLabel = (status: string) =>
  STATUS_LABELS[status as MachineStatus] ?? status;
const eventLabel = (type: string) =>
  EVENT_LABELS[type as MachineEventType] ?? type;

const STATUS_FILTER = [
  { value: '', label: 'Todos' },
  ...(Object.keys(STATUS_LABELS) as MachineStatus[]).map((value) => ({
    value,
    label: STATUS_LABELS[value],
  })),
];

const fmtDate = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';

type Dialog =
  | { kind: 'create' }
  | { kind: 'assign'; machine: PlatformMachine }
  | { kind: 'release' | 'retire'; machine: PlatformMachine }
  | { kind: 'events'; machine: PlatformMachine };

const PAGE_SIZE = 20;

export default function AdminMaquinetasPage() {
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const fieldTheme: 'light' | 'dark' =
    resolvedTheme === 'dark' ? 'dark' : 'light';
  const [status, setStatus] = useState('');
  const [platformTag, setPlatformTag] = useState('');
  const [search, setSearch] = useState('');
  const [localSearch, setLocalSearch] = useDebouncedInput(search, (v) => {
    setSearch(v);
    setPage(1);
  });
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [serial, setSerial] = useState('');
  const [note, setNote] = useState('');
  const [targetTag, setTargetTag] = useState('');

  const { data, isPending, error } = usePlatformMachines({
    page,
    limit: PAGE_SIZE,
    status: status || undefined,
    platformTag: platformTag || undefined,
    search: search || undefined,
  });
  const actions = usePlatformMachineActions();
  const events = usePlatformMachineEvents(
    dialog?.kind === 'events' ? dialog.machine.id : null,
  );

  const close = () => {
    setDialog(null);
    setSerial('');
    setNote('');
    setTargetTag('');
  };

  const run = async (work: () => Promise<unknown>, success: string) => {
    try {
      await work();
      toast({ type: 'success', title: success });
      close();
    } catch (e) {
      // 409 carries the backend reason (stale version, wrong state, inactive platform).
      toast({
        type: 'error',
        title: 'Não foi possível concluir',
        description: e instanceof Error ? e.message : undefined,
      });
    }
  };

  const columns = useMemo<DataTableColumn<PlatformMachine>[]>(
    () => [
      {
        key: 'serial',
        header: 'SERIAL',
        className: 'text-left pl-4',
        headerClassName: 'text-left pl-4',
        render: (m) => <span className="font-mono text-sm">{m.serial}</span>,
      },
      {
        key: 'note',
        header: 'OBSERVAÇÃO',
        className: 'text-left',
        headerClassName: 'text-left',
        render: (m) => (
          <span className="block max-w-[220px] truncate text-sm text-zinc-600 dark:text-zinc-400">
            {m.note || '-'}
          </span>
        ),
      },
      {
        key: 'platform',
        header: 'PLATAFORMA',
        className: 'text-left',
        headerClassName: 'text-left',
        render: (m) => (
          <span className="text-sm">{m.platform?.name ?? '-'}</span>
        ),
      },
      {
        key: 'status',
        header: 'STATUS',
        className: 'text-center',
        headerClassName: 'text-center',
        render: (m) => (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[m.status] ?? ''}`}
          >
            {statusLabel(m.status)}
          </span>
        ),
      },
      {
        key: 'assignedAt',
        header: 'ATRIBUÍDA EM',
        className: 'text-center',
        headerClassName: 'text-center',
        render: (m) => (
          <span className="text-sm text-zinc-600 dark:text-zinc-400">
            {fmtDate(m.assignedAt)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'AÇÕES',
        className: 'text-center',
        headerClassName: 'text-center',
        render: (m) => (
          <div className="flex items-center justify-center gap-1.5">
            {m.status !== 'RETIRED' && (
              <IconAction
                label={m.status === 'ASSIGNED' ? 'Reatribuir' : 'Atribuir'}
                tone="violet"
                onClick={() => setDialog({ kind: 'assign', machine: m })}
              >
                {m.status === 'ASSIGNED' ? (
                  <ArrowRightLeft size={16} />
                ) : (
                  <Link2 size={16} />
                )}
              </IconAction>
            )}
            {m.status === 'ASSIGNED' && (
              <IconAction
                label="Liberar"
                tone="amber"
                onClick={() => setDialog({ kind: 'release', machine: m })}
              >
                <Undo2 size={16} />
              </IconAction>
            )}
            {m.status !== 'RETIRED' && (
              <IconAction
                label="Aposentar"
                tone="red"
                onClick={() => setDialog({ kind: 'retire', machine: m })}
              >
                <Archive size={16} />
              </IconAction>
            )}
            <IconAction
              label="Histórico"
              tone="neutral"
              onClick={() => setDialog({ kind: 'events', machine: m })}
            >
              <History size={16} />
            </IconAction>
          </div>
        ),
      },
    ],
    [],
  );

  const machine = dialog && 'machine' in dialog ? dialog.machine : null;
  const reassigning =
    dialog?.kind === 'assign' && machine?.status === 'ASSIGNED';

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Registro de maquinetas</h1>
        <Button onClick={() => setDialog({ kind: 'create' })}>
          <Plus /> Cadastrar serial
        </Button>
      </div>

      <div className="relative z-30 grid gap-3 rounded-3xl border border-white/40 bg-white/70 p-4 backdrop-blur-xl md:grid-cols-3 dark:border-white/10 dark:bg-white/5">
        <Input
          label="Buscar:"
          placeholder="Serial, observação ou plataforma"
          value={localSearch}
          onChange={setLocalSearch}
          theme={fieldTheme}
          variant="navbar"
        />
        <Dropdown
          label="Status:"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={STATUS_FILTER}
        />
        <PlatformSelect
          label="Plataforma:"
          value={platformTag}
          emptyLabel="Todas as plataformas"
          onChange={(tag) => {
            setPlatformTag(tag);
            setPage(1);
          }}
        />
        {error ? (
          <p className="text-sm text-red-600 md:col-span-3">
            {(error as Error).message}
          </p>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        rows={data?.machines ?? []}
        loading={isPending}
        emptyTitle="Nenhuma maquineta cadastrada"
        page={page}
        pageSize={PAGE_SIZE}
        total={data?.meta.total ?? 0}
        onPageChange={setPage}
        minWidth="min-w-[1000px]"
      />

      <Modal
        open={dialog?.kind === 'create'}
        title="Cadastrar serial"
        onClose={close}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              disabled={!serial.trim() || actions.create.isPending}
              onClick={() =>
                run(
                  () =>
                    actions.create.mutateAsync({
                      serial: serial.trim(),
                      note: note.trim() || undefined,
                    }),
                  'Serial cadastrado',
                )
              }
            >
              Cadastrar
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            label="Serial"
            value={serial}
            onChange={setSerial}
            theme={fieldTheme}
            variant="navbar"
          />
          <Input
            label="Observação (opcional)"
            value={note}
            onChange={setNote}
            theme={fieldTheme}
            variant="navbar"
          />
        </div>
      </Modal>

      <Modal
        open={dialog?.kind === 'assign'}
        title={reassigning ? 'Reatribuir maquineta' : 'Atribuir maquineta'}
        onClose={close}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              disabled={!targetTag || actions.assign.isPending}
              onClick={() =>
                machine &&
                run(
                  () =>
                    actions.assign.mutateAsync({
                      id: machine.id,
                      platformTag: targetTag,
                      // Only the explicit confirmation of this dialog moves a machine between platforms.
                      reassign: reassigning ? true : undefined,
                      version: machine.version,
                    }),
                  reassigning ? 'Maquineta reatribuída' : 'Maquineta atribuída',
                )
              }
            >
              {reassigning ? 'Confirmar reatribuição' : 'Atribuir'}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Serial <span className="font-mono">{machine?.serial}</span>
          </p>
          {reassigning && (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
              Esta maquineta está atribuída a {machine?.platform?.name}. As
              vendas já sincronizadas não mudam; só as novas seguem a nova
              plataforma.
            </p>
          )}
          <PlatformSelect
            label="Plataforma"
            value={targetTag}
            onChange={setTargetTag}
          />
        </div>
      </Modal>

      <Modal
        open={dialog?.kind === 'release' || dialog?.kind === 'retire'}
        title={
          dialog?.kind === 'retire'
            ? 'Aposentar maquineta'
            : 'Liberar maquineta'
        }
        onClose={close}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={actions.release.isPending || actions.retire.isPending}
              onClick={() =>
                machine &&
                (dialog?.kind === 'retire'
                  ? run(
                      () =>
                        actions.retire.mutateAsync({
                          id: machine.id,
                          version: machine.version,
                        }),
                      'Maquineta aposentada',
                    )
                  : run(
                      () =>
                        actions.release.mutateAsync({
                          id: machine.id,
                          version: machine.version,
                        }),
                      'Maquineta devolvida ao estoque',
                    ))
              }
            >
              {dialog?.kind === 'retire' ? 'Aposentar' : 'Liberar'}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {dialog?.kind === 'retire'
            ? `Aposentar ${machine?.serial}? Ela não poderá mais ser atribuída e suas vendas deixam de ser atribuídas a uma plataforma.`
            : `Devolver ${machine?.serial} ao estoque? Novas vendas deixam de ser atribuídas a ${machine?.platform?.name}; as já sincronizadas não mudam.`}
        </p>
      </Modal>

      <Modal
        open={dialog?.kind === 'events'}
        title={`Histórico de ${machine?.serial ?? ''}`}
        onClose={close}
      >
        {events.isPending ? (
          <p className="text-sm text-zinc-500">Carregando...</p>
        ) : events.error ? (
          <p className="text-sm text-red-600">
            {(events.error as Error).message}
          </p>
        ) : (
          <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
            {(events.data ?? []).map((event) => (
              <li
                key={event.id}
                className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-white/10"
              >
                <div className="font-medium">{eventLabel(event.type)}</div>
                <div className="text-xs text-zinc-500">
                  {fmtDate(event.createdAt)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
