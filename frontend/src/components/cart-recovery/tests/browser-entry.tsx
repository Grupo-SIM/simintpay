import { createRoot } from 'react-dom/client';
import { ToastProvider } from '@/components/ui/Toast';
import RecuperacaoCarrinhoPage from '@/app/(dashboard)/recuperacao-carrinho/page';
import { CartRecoverySellerSection } from '../CartRecoverySellerSection';

localStorage.setItem('access_token', 'local-test');
createRoot(document.getElementById('root')!).render(
  <ToastProvider>
    {location.pathname === '/painel' ? (
      <RecuperacaoCarrinhoPage />
    ) : (
      <CartRecoverySellerSection />
    )}
  </ToastProvider>,
);
