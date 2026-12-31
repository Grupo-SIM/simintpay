'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useClienteApi } from '@/app/(dashboard)/cliente/_shared';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { useToast } from '@/components/ui/Toast';

type Values = {
  enabled: boolean;
  autoContact: boolean;
  recoveryShareBps: number;
  step1Minutes: number;
  step2Minutes: number;
  step3Minutes: number;
  declinedStep1Minutes: number;
  windowStartHour: number;
  windowEndHour: number;
  minAmountCents: number;
  controlGroupPercent: number;
  couponEnabled: boolean;
  maxDiscountPercent: number;
};

type Settings = {
  scope: string;
  effective: Values;
  overrides: Partial<Values>;
  defaults: Values;
};

type Channel = {
  configured: boolean;
  channel: {
    phoneNumber: string;
    session: string;
    isActive: boolean;
  } | null;
  provider: { driver: string | null; baseUrlConfigured: boolean };
};

type Tri = 'inherit' | 'on' | 'off';

function triFrom(value: boolean | undefined, inherit: boolean): Tri {
  if (inherit) return value === false ? 'off' : 'on';
  if (value === undefined) return 'inherit';
  return value ? 'on' : 'off';
}

function NumberText({
  label,
  value,
  onCommit,
  suffix,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  suffix?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
      {label}
      <span className="flex items-center gap-1">
        <input
          type="text"
          inputMode="decimal"
          className="w-full rounded border border-zinc-300 bg-transparent px-2 py-1 text-sm text-zinc-900 dark:border-white/20 dark:text-zinc-100"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            const number = Number(draft.replace(',', '.'));
            if (Number.isFinite(number) && number >= 0) onCommit(number);
            else setDraft(String(value));
          }}
        />
        {suffix ? <span>{suffix}</span> : null}
      </span>
    </label>
  );
}

function Choice({
  value,
  onChange,
  labels,
}: {
  value: Tri;
  onChange: (value: Tri) => void;
  labels: { inherit: string; on: string; off: string };
}) {
  return (
    <span className="flex gap-1">
      {(['inherit', 'on', 'off'] as const).map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={`cursor-pointer rounded border px-2 py-1 text-xs ${
            value === option
              ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300'
              : 'border-zinc-300 dark:border-white/20'
          }`}
        >
          {labels[option]}
        </button>
      ))}
    </span>
  );
}

/** Cart recovery settings for the admin (GLOBAL or one platform tag). */
export function CartRecoveryAdminSection({ tag = 'GLOBAL' }: { tag?: string }) {
  const api = useClienteApi();
  const client = useQueryClient();
  const { toast } = useToast();
  const global = tag === 'GLOBAL';
  const base = `/admin/cart-recovery`;
  const settings = useQuery({
    queryKey: ['cart-recovery-settings', tag],
    queryFn: () =>
      api.get<Settings>(`${base}/settings/${encodeURIComponent(tag)}`),
  });
  const channel = useQuery({
    queryKey: ['cart-recovery-channel'],
    enabled: global,
    queryFn: () => api.get<Channel>(`${base}/channel`),
  });
  const [enabled, setEnabled] = useState<Tri | null>(null);
  const [autoContact, setAutoContact] = useState<Tri | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const [step1, setStep1] = useState<number | null>(null);
  const [step2, setStep2] = useState<number | null>(null);
  const [step3, setStep3] = useState<number | null>(null);
  const [declined, setDeclined] = useState<number | null>(null);
  const [startHour, setStartHour] = useState<number | null>(null);
  const [endHour, setEndHour] = useState<number | null>(null);
  const [minAmount, setMinAmount] = useState<number | null>(null);
  const [control, setControl] = useState<number | null>(null);
  const [coupon, setCoupon] = useState<Tri | null>(null);
  const [maxDiscount, setMaxDiscount] = useState<number | null>(null);
  const [phone, setPhone] = useState('');
  const [session, setSession] = useState('default');
  const [channelActive, setChannelActive] = useState(true);

  useEffect(() => {
    const data = channel.data?.channel;
    if (!data) return;
    setPhone(data.phoneNumber);
    setSession(data.session);
    setChannelActive(data.isActive);
  }, [channel.data]);

  const toTri = (value: Tri | null): boolean | null | undefined =>
    value === null ? undefined : value === 'inherit' ? null : value === 'on';
  const save = useMutation({
    mutationFn: () =>
      api.patch(`${base}/settings/${encodeURIComponent(tag)}`, {
        enabled: toTri(enabled),
        autoContact: toTri(autoContact),
        recoveryShareBps: share === null ? undefined : Math.round(share * 100),
        step1Minutes: step1 ?? undefined,
        step2Minutes: step2 ?? undefined,
        step3Minutes: step3 ?? undefined,
        declinedStep1Minutes: declined ?? undefined,
        windowStartHour: startHour === null ? undefined : Math.round(startHour),
        windowEndHour: endHour === null ? undefined : Math.round(endHour),
        minAmountCents:
          minAmount === null ? undefined : Math.round(minAmount * 100),
        controlGroupPercent: control === null ? undefined : Math.round(control),
        couponEnabled: toTri(coupon),
        maxDiscountPercent:
          maxDiscount === null ? undefined : Math.round(maxDiscount),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['cart-recovery-settings'] });
      setEnabled(null);
      setAutoContact(null);
      setShare(null);
      setStep1(null);
      setStep2(null);
      setStep3(null);
      setDeclined(null);
      setStartHour(null);
      setEndHour(null);
      setMinAmount(null);
      setControl(null);
      setCoupon(null);
      setMaxDiscount(null);
      toast({ type: 'success', title: 'Recuperação de carrinho salva' });
    },
    onError: (error: Error) =>
      toast({
        type: 'error',
        title: 'Falha ao salvar recuperação de carrinho',
        description: error.message,
      }),
  });

  const saveChannel = useMutation({
    mutationFn: () =>
      api.put(`${base}/channel`, {
        phoneNumber: phone.trim(),
        session: session.trim() || 'default',
        isActive: channelActive,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['cart-recovery-channel'] });
      toast({ type: 'success', title: 'Número de WhatsApp salvo' });
    },
    onError: (error: Error) =>
      toast({
        type: 'error',
        title: 'Falha ao salvar número',
        description: error.message,
      }),
  });

  if (settings.isPending)
    return (
      <div
        role="status"
        aria-label="Carregando recuperação de carrinho"
        className="h-24 animate-pulse rounded-xl bg-zinc-200 dark:bg-white/10"
      />
    );
  if (settings.isError)
    return (
      <div role="alert">
        Falha ao carregar recuperação de carrinho.{' '}
        <button
          type="button"
          className="cursor-pointer rounded border p-2"
          onClick={() => void settings.refetch()}
        >
          Tentar novamente
        </button>
      </div>
    );

  const effective = settings.data.effective;
  const hasChanges = [
    enabled,
    autoContact,
    share,
    step1,
    step2,
    step3,
    declined,
    startHour,
    endHour,
    minAmount,
    control,
    coupon,
    maxDiscount,
  ].some((value) => value !== null);

  return (
    <div className="space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/5">
      <div>
        <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Recuperação de carrinho
        </h3>
        <p className="text-xs text-zinc-500">
          A IA procura quem abandonou o checkout, conversa pelo WhatsApp e cobra
          uma coparticipação sobre o líquido do vendedor na venda recuperada.
          Ligada por padrão para todos os vendedores; eles podem desligar.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-2 sm:col-span-2">
          <span className="text-sm">Recuperação</span>
          <Choice
            value={enabled ?? triFrom(settings.data.overrides.enabled, global)}
            onChange={setEnabled}
            labels={{ inherit: 'Herdar', on: 'Ligada', off: 'Desligada' }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 sm:col-span-2">
          <span className="text-sm">Contato automático pelo WhatsApp</span>
          <Choice
            value={
              autoContact ??
              triFrom(settings.data.overrides.autoContact, global)
            }
            onChange={setAutoContact}
            labels={{ inherit: 'Herdar', on: 'Ligado', off: 'Desligado' }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 sm:col-span-2">
          <span className="text-sm">Permitir cupom na 3ª mensagem</span>
          <Choice
            value={
              coupon ?? triFrom(settings.data.overrides.couponEnabled, global)
            }
            onChange={setCoupon}
            labels={{ inherit: 'Herdar', on: 'Sim', off: 'Não' }}
          />
        </div>
        <NumberText
          label="Coparticipação (% do líquido do vendedor)"
          value={share ?? effective.recoveryShareBps / 100}
          onCommit={setShare}
          suffix="%"
        />
        <NumberText
          label="Valor mínimo do carrinho"
          value={minAmount ?? effective.minAmountCents / 100}
          onCommit={setMinAmount}
          suffix="R$"
        />
        <NumberText
          label="1º contato (min)"
          value={step1 ?? effective.step1Minutes}
          onCommit={setStep1}
        />
        <NumberText
          label="Cartão recusado, 1º contato (min)"
          value={declined ?? effective.declinedStep1Minutes}
          onCommit={setDeclined}
        />
        <NumberText
          label="2º contato (min)"
          value={step2 ?? effective.step2Minutes}
          onCommit={setStep2}
        />
        <NumberText
          label="3º contato (min)"
          value={step3 ?? effective.step3Minutes}
          onCommit={setStep3}
        />
        <NumberText
          label="Início da janela de envio (hora)"
          value={startHour ?? effective.windowStartHour}
          onCommit={setStartHour}
        />
        <NumberText
          label="Fim da janela de envio (hora)"
          value={endHour ?? effective.windowEndHour}
          onCommit={setEndHour}
        />
        <NumberText
          label="Grupo de controle (%)"
          value={control ?? effective.controlGroupPercent}
          onCommit={setControl}
          suffix="%"
        />
        <NumberText
          label="Desconto máximo do cupom (%)"
          value={maxDiscount ?? effective.maxDiscountPercent}
          onCommit={setMaxDiscount}
          suffix="%"
        />
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={!hasChanges || save.isPending}
          className="cursor-pointer rounded border px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => save.mutate()}
        >
          Salvar
        </button>
      </div>
      {global && (
        <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-white/10">
          <h4 className="text-sm font-semibold">Número de WhatsApp</h4>
          <p className="text-xs text-zinc-500">
            Número (E.164) conectado ao WAHA que envia as mensagens. Sem número
            ativo, os carrinhos são registrados e nada é enviado.
            {channel.data?.provider.driver
              ? ` Driver: ${channel.data.provider.driver}.`
              : ' Driver WHATSAPP_DRIVER não configurado.'}
            {channel.data && !channel.data.provider.baseUrlConfigured
              ? ' WAHA_BASE_URL não configurado.'
              : ''}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              Telefone
              <input
                type="text"
                className="rounded border border-zinc-300 bg-transparent px-2 py-1 text-sm text-zinc-900 dark:border-white/20 dark:text-zinc-100"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+5511999999999"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              Sessão WAHA
              <input
                type="text"
                className="rounded border border-zinc-300 bg-transparent px-2 py-1 text-sm text-zinc-900 dark:border-white/20 dark:text-zinc-100"
                value={session}
                onChange={(event) => setSession(event.target.value)}
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">Enviar</span>
              <FormSwitch
                aria-label="Número de WhatsApp ativo"
                checked={channelActive}
                onChange={setChannelActive}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!phone.trim() || saveChannel.isPending}
              className="cursor-pointer rounded border px-4 py-2 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => saveChannel.mutate()}
            >
              Salvar número
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
