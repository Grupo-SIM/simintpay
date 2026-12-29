'use client';

import { useEffect, useState } from 'react';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  cpf?: string | null;
  cnpj?: string | null;
  isAdmin: boolean;
  /** Definido pelo GET /auth/me (back-simpay). */
  isMasterAdmin?: boolean;
  /** Cliente SimintPay (auto-cadastrado). */
  isClient?: boolean;
  clientStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  /** Definido pelo GET /auth/me (back-simpay). */
  isAffiliate?: boolean;
  affiliateCode?: string | null;
  tenantModule: { slug: string; name: string } | null;
  modulo?: { slug: string; name: string } | null;
  wallet?: {
    balance: number;
    lockedBalance: number;
    availableBalance: number;
    netBalance: number;
  };
};

// Module-level cache to avoid multiple API calls across components
let cachedUser: CurrentUser | null = null;
let cachePromise: Promise<CurrentUser | null> | null = null;

function fetchCurrentUser(): Promise<CurrentUser | null> {
  const token = localStorage.getItem('access_token');
  if (!token) return Promise.resolve(null);

  const api = createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => token,
  });

  return api
    .get<{ data: CurrentUser }>('/auth/me')
    .then((res) => res.data)
    .catch(() => null);
}

export function clearUserCache() {
  cachedUser = null;
  cachePromise = null;
}

/** Instâncias montadas do hook: todas precisam receber o usuário revalidado. */
const listeners = new Set<(user: CurrentUser) => void>();

/** Revalida o usuário logado (ex.: após um saque alterar o saldo) em todas as telas montadas. */
export async function refreshCurrentUser() {
  const token = localStorage.getItem('access_token');
  const user = await fetchCurrentUser();
  // Falha de rede mantém o usuário atual; troca de sessão durante a busca descarta a resposta.
  if (!user || localStorage.getItem('access_token') !== token) return;
  cachedUser = user;
  cachePromise = Promise.resolve(user);
  listeners.forEach((listener) => listener(user));
}

export function useCurrentUser() {
  const [user, setUser] = useState<CurrentUser | null>(cachedUser);
  const [loading, setLoading] = useState(!cachedUser);

  useEffect(() => {
    if (!cachePromise) {
      cachePromise = (
        cachedUser ? Promise.resolve(cachedUser) : fetchCurrentUser()
      ).then((u) => {
        cachedUser = u;
        return u;
      });
    }

    cachePromise.then((u) => {
      setUser(u);
      setLoading(false);
    });

    listeners.add(setUser);
    return () => {
      listeners.delete(setUser);
    };
  }, []);

  return { user, loading };
}
