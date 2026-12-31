'use client';

import { ParticipationsButton } from '@/components/participations';
import { PixelButton } from '@/components/pixels';
import { usePlatformOwners } from '@/hooks/use-platform-owners';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useClienteApi } from '@/app/(dashboard)/cliente/_shared';
import { FinancialPolicyEditor } from '@/components/platforms/FinancialPolicyEditor';
import { CashbackDomSection } from '@/components/platforms/CashbackDomSection';
import { TaxaScopeToggle } from '@/components/platforms/TaxaScopeToggle';
import { WithdrawalSection } from '@/components/platforms/WithdrawalSection';
import { PlatformSettingsModal } from '@/components/platforms/PlatformSettingsModal';
import { CartRecoveryAdminSection } from '@/components/cart-recovery/CartRecoveryAdminSection';
import { Button } from '@/components/ui/Button';
import { Settings } from 'lucide-react';
import { PlatformSelectionHeader } from '@/components/platforms/PlatformSelectionHeader';
import type { Platform } from '@/components/platforms/types';

export default function AdminTaxasPlataformasPage() {
  const owners = usePlatformOwners();
  const { user, loading } = useCurrentUser();
  const api = useClienteApi();
  const [tag, setTag] = useState('GLOBAL');
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isUser = tag.startsWith('USER:');
  const platforms = useQuery({
    queryKey: ['admin-platforms', user?.id],
    enabled: !!user?.isAdmin,
    queryFn: () => api.get<{ data: Platform[] }>('/platforms'),
  });
  if (loading)
    return (
      <div
        role="status"
        aria-label="Verificando acesso"
        className="h-80 animate-pulse rounded-xl bg-zinc-200 dark:bg-white/10"
      />
    );
  if (!user?.isAdmin)
    return <p role="alert">Acesso exclusivo do administrador.</p>;
  if (platforms.isPending || owners.isLoading)
    return (
      <div
        role="status"
        aria-label="Carregando plataformas"
        className="h-80 animate-pulse rounded-xl bg-zinc-200 dark:bg-white/10"
      />
    );
  if (platforms.isError || owners.isError)
    return (
      <p role="alert">
        Falha ao carregar plataformas.{' '}
        <button
          type="button"
          className="cursor-pointer rounded border p-2"
          onClick={() => {
            void platforms.refetch();
            owners.retry();
          }}
        >
          Tentar novamente
        </button>
      </p>
    );
  const selectedPlatform = platforms.data.data.find(
    (platform) => platform.tag === tag,
  );
  const sections = (
    <>
      {(tag === 'GLOBAL' || isUser) && (
        <CashbackDomSection key={`cashback-${tag}`} tag={tag} />
      )}
      <WithdrawalSection key={`withdrawal-${tag}`} tag={tag} />
      <FinancialPolicyEditor key={tag} tag={tag} admin />
      {!isUser && (
        <CartRecoveryAdminSection key={`recovery-${tag}`} tag={tag} />
      )}
    </>
  );
  return (
    <div className="space-y-5">
      <PlatformSelectionHeader
        platforms={platforms.data.data}
        selectedTag={tag}
        admin
        onSelect={(next) => {
          setTag(next);
          setUserLabel(null);
          setSettingsOpen(false);
        }}
        onSelectUser={(next, label) => {
          setTag(next);
          setUserLabel(label);
          setSettingsOpen(false);
        }}
        userLabel={userLabel}
      />
      {isUser && (
        <p role="status" className="text-sm font-medium">
          Configurando o usuário: {userLabel ?? tag}
        </p>
      )}
      {!isUser && selectedPlatform?.id && (
        <div className="flex justify-end gap-2">
          <ParticipationsButton
            product="plataformas"
            productId={selectedPlatform.id}
          />
          <PixelButton product="plataformas" productId={selectedPlatform.id} />
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
            Configurações
          </Button>
        </div>
      )}
      {settingsOpen && selectedPlatform?.id && (
        <PlatformSettingsModal
          key={selectedPlatform.id}
          platformId={selectedPlatform.id}
          name={selectedPlatform.name}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {tag === 'GLOBAL' ? (
        sections
      ) : (
        <TaxaScopeToggle key={`scope-${tag}`} tag={tag}>
          {sections}
        </TaxaScopeToggle>
      )}
    </div>
  );
}
