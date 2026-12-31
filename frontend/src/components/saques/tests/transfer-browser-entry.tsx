import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import TransferenciasPage from '@/app/(dashboard)/transferencias/page';
import { ToastProvider } from '@/components/ui/Toast';
import { useCurrentUser } from '@/hooks/use-current-user';
import { formatBRL } from '@/features/saques/utils/saques-format';

function CurrentUserBalance() {
  const { user } = useCurrentUser();
  return (
    <p data-testid="current-user-balance">
      {formatBRL(user?.wallet?.netBalance ?? 0)}
    </p>
  );
}

localStorage.setItem('access_token', 'local-test');
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <ToastProvider>
      <CurrentUserBalance />
      <TransferenciasPage />
    </ToastProvider>
  </QueryClientProvider>,
);
