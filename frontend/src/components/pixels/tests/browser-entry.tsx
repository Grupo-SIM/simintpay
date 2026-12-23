import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { ParticipationsButton } from '@/components/participations/ParticipationsButton';
import { ParticipatingOffers } from '../ParticipatingOffers';
import { PixelButton } from '../PixelButton';

localStorage.setItem('access_token', 'local-test');
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <ToastProvider>
      <div className="flex flex-col gap-6 p-4">
        {new URLSearchParams(location.search).get('mode') === 'people' ? (
          <ParticipationsButton
            product={
              new URLSearchParams(location.search).get('product') === 'ofertas'
                ? 'ofertas'
                : 'plataformas'
            }
            productId="p1"
          />
        ) : new URLSearchParams(location.search).get('mode') === 'offers' ? (
          <ParticipatingOffers />
        ) : new URLSearchParams(location.search).get('mode') ===
          'participant' ? (
          <PixelButton
            product="plataformas"
            productId="p9"
            mode="participant"
          />
        ) : (
          <PixelButton product="plataformas" productId="p1" />
        )}
      </div>
    </ToastProvider>
  </QueryClientProvider>,
);
