import type { ApiClient } from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import type {
  CreateTransferenciaInput,
  CreateTransferenciaResult,
} from '../types/transferencias.types';

export async function resolveTransferRecipient(
  api: ApiClient,
  destinatario: string,
) {
  const res = await api.get<{ data: { nome: string } }>(
    endpoints.transferencias.recipient,
    { query: { destinatario } },
  );
  return res.data;
}

export async function createTransferencia(
  api: ApiClient,
  input: CreateTransferenciaInput,
) {
  return api.post<CreateTransferenciaResult>(
    endpoints.transferencias.create,
    input,
  );
}
