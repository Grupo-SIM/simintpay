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
let refreshGeneration = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** Intervalo de revalidação enquanto há saldo bloqueado (saque pendente). */
const PENDING_POLL_MS = 60_000;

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

/** Instâncias montadas do hook: todas precisam receber o usuário revalidado. */
const listeners = new Set<(user: CurrentUser) => void>();

function hasBlockedBalance() {
  return (cachedUser?.wallet?.lockedBalance ?? 0) > 0;
}

/** Revalida o usuário enquanto houver saldo bloqueado e alguma tela montada. */
function syncPolling() {
  const shouldPoll = listeners.size > 0 && hasBlockedBalance();
  if (shouldPoll && pollTimer === null) {
    pollTimer = setInterval(() => {
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
        void refreshCurrentUser();
      }
    }, PENDING_POLL_MS);
  } else if (!shouldPoll && pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

/** Revalida o usuário logado (ex.: após um saque alterar o saldo) em todas as telas montadas. */
export async function refreshCurrentUser(): Promise<void> {
  const generation = ++refreshGeneration;
  const token = localStorage.getItem('access_token');
  const user = await fetchCurrentUser();
  // Uma revalidação mais nova já substituiu esta.
  if (generation !== refreshGeneration) return;
  // Falha de rede mantém o usuário atual; troca de sessão durante a busca descarta a resposta.
  if (!user || localStorage.getItem('access_token') !== token) {
    syncPolling();
    return;
  }
  cachedUser = user;
  cachePromise = Promise.resolve(user);
  listeners.forEach((listener) => listener(user));
  syncPolling();
}

export function clearUserCache() {
  cachedUser = null;
  cachePromise = null;
  syncPolling();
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
        syncPolling();
        return u;
      });
    }

    cachePromise.then((u) => {
      setUser(u);
      setLoading(false);
    });

    listeners.add(setUser);
    syncPolling();
    return () => {
      listeners.delete(setUser);
      syncPolling();
    };
  }, []);

  return { user, loading };
}
