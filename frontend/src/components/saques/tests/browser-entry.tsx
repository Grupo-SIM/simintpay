import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AppRouterContext,
  type AppRouterInstance,
} from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  PathnameContext,
  SearchParamsContext,
} from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { createRoot } from 'react-dom/client';
import SaquesPage from '@/app/(dashboard)/saques/page';
import { ToastProvider } from '@/components/ui/Toast';

const router = {
  push: () => {},
  replace: () => {},
} as unknown as AppRouterInstance;
const searchParams = new URLSearchParams();

localStorage.setItem('access_token', 'local-test');
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value="/saques">
        <SearchParamsContext.Provider value={searchParams}>
          <ToastProvider>
            <SaquesPage />
          </ToastProvider>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>
  </QueryClientProvider>,
);
