'use client';

import { useEffect, useState } from 'react';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { useToast } from '@/components/ui/Toast';

type Platform = {
  tag: string;
  name: string;
  adminEnabled: boolean;
  sellerEnabled: boolean;
  effectiveEnabled: boolean;
};

type Settings = {
  seller: { enabled: boolean };
  platforms: Platform[];
};

function makeApi() {
  return createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
}

const PATH = '/cart-recovery/settings';

/** Seller switches: recovery on/off for all offers and for each platform. */
export function CartRecoverySellerSection() {
  const { toast } = useToast();
  const [data, setData] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    makeApi()
      .get<Settings>(PATH)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled)
          toast({
            type: 'error',
            title: 'Falha ao carregar recuperação de carrinho',
          });
      });
    return () => {
      cancelled = true;
    };
  }, [toast]);

  async function update(body: {
    enabled?: boolean;
    platforms?: { tag: string; enabled: boolean }[];
  }) {
    if (saving) return;
    setSaving(true);
    try {
      const res = await makeApi().patch<Settings>(PATH, body);
      setData(res);
      toast({
        type: 'success',
        title: res.seller.enabled
          ? 'Recuperação de carrinho ligada'
          : 'Recuperação de carrinho desligada',
      });
    } catch (err: unknown) {
      const msg =
        (err as { message?: string })?.message ??
        'Erro ao salvar recuperação de carrinho.';
      toast({ type: 'error', title: 'Erro', description: msg });
    } finally {
      setSaving(false);
    }
  }

  if (!data)
    return (
      <section className="rounded-[2rem] border border-white/40 bg-white/70 p-8 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.15)] backdrop-blur-2xl dark:border-white/10 dark:bg-white/5">
        <div
          role="status"
          aria-label="Carregando recuperação de carrinho"
          className="h-16 animate-pulse rounded-xl bg-zinc-200 dark:bg-white/10"
        />
      </section>
    );

  return (
    <section className="rounded-[2rem] border border-white/40 bg-white/70 p-8 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.15)] backdrop-blur-2xl dark:border-white/10 dark:bg-white/5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
            Recuperação de carrinho
          </h2>
          <p className="text-xs text-zinc-500">
            Procuramos quem abandonou o checkout e conversamos pelo WhatsApp. Na
            venda recuperada, a SimIntPay recebe uma coparticipação sobre o seu
            líquido. Você pode desligar para todas as ofertas ou por plataforma.
          </p>
        </div>
        <FormSwitch
          aria-label="Recuperação de carrinho"
          aria-busy={saving}
          checked={data.seller.enabled}
          onChange={(on) => void update({ enabled: on })}
        />
      </div>
      {data.platforms.length > 0 && (
        <div className="mt-6 space-y-3 border-t border-zinc-200 pt-4 dark:border-white/10">
          {data.platforms.map((platform) => (
            <div
              key={platform.tag}
              className="flex items-center justify-between gap-3"
            >
              <span className="text-sm text-zinc-700 dark:text-zinc-300">
                {platform.name}
                {!platform.adminEnabled && (
                  <span className="ml-2 text-xs text-zinc-500">
                    desligada pelo administrador
                  </span>
                )}
              </span>
              <FormSwitch
                aria-label={`Recuperação de carrinho em ${platform.name}`}
                aria-busy={saving}
                checked={platform.effectiveEnabled}
                onChange={(on) =>
                  void update({
                    platforms: [{ tag: platform.tag, enabled: on }],
                  })
                }
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
