'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import {
  createTransferencia,
  resolveTransferRecipient,
} from '../services/transferencias.service';
import { refreshCurrentUser } from '@/hooks/use-current-user';
import type { CreateTransferenciaInput } from '../types/transferencias.types';

function makeApiClient() {
  return createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
}

export function useResolveTransferRecipient() {
  return useMutation({
    mutationFn: (destinatario: string) =>
      resolveTransferRecipient(makeApiClient(), destinatario),
  });
}

export function useCreateTransferencia() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTransferenciaInput) =>
      createTransferencia(makeApiClient(), input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['saques'] });
      queryClient.invalidateQueries({ queryKey: ['extrato'] });
      void refreshCurrentUser();
    },
  });
}
