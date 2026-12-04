import type { ApiClient } from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import type {
  ListMaquinetasResponse,
  ListPlatformMachinesParams,
  ListPlatformMachinesResponse,
  PlatformMachine,
  PlatformMachineEvent,
  PlatformSerial,
  SyncMaquinetasResponse,
} from '../types/maquinetas.types';

export async function listMaquinetas(
  api: ApiClient,
  params?: {
    page?: number;
    limit?: number;
    status?: string;
    startDate?: string;
    endDate?: string;
  },
): Promise<ListMaquinetasResponse> {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.status) query.set('status', params.status);
  if (params?.startDate) query.set('startDate', params.startDate);
  if (params?.endDate) query.set('endDate', params.endDate);

  const url = query.toString()
    ? `${endpoints.maquinetas.list}?${query.toString()}`
    : endpoints.maquinetas.list;

  const res = await api.get<ListMaquinetasResponse>(url);
  return {
    transactions: res.transactions ?? [],
    meta: res.meta ?? { page: 1, limit: 20, total: 0, totalPages: 0 },
  };
}

export async function syncMaquinetas(
  api: ApiClient,
): Promise<SyncMaquinetasResponse> {
  return api.post<SyncMaquinetasResponse>(endpoints.maquinetas.sync, {});
}

export async function listPlatformMachines(
  api: ApiClient,
  params: ListPlatformMachinesParams,
): Promise<ListPlatformMachinesResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value) query.set(key, String(value));
  const qs = query.toString();
  return api.get<ListPlatformMachinesResponse>(
    qs
      ? `${endpoints.maquinetas.registry.list}?${qs}`
      : endpoints.maquinetas.registry.list,
  );
}

export function createPlatformMachine(
  api: ApiClient,
  body: { serial: string; note?: string },
) {
  return api.post<PlatformMachine>(endpoints.maquinetas.registry.list, body);
}

export function assignPlatformMachine(
  api: ApiClient,
  id: string,
  body: { platformTag: string; reassign?: boolean; version?: number },
) {
  return api.post<PlatformMachine>(
    endpoints.maquinetas.registry.assign(id),
    body,
  );
}

export function releasePlatformMachine(
  api: ApiClient,
  id: string,
  body: { version?: number },
) {
  return api.post<PlatformMachine>(
    endpoints.maquinetas.registry.release(id),
    body,
  );
}

export function retirePlatformMachine(
  api: ApiClient,
  id: string,
  body: { version?: number },
) {
  return api.post<PlatformMachine>(
    endpoints.maquinetas.registry.retire(id),
    body,
  );
}

export async function listPlatformMachineEvents(api: ApiClient, id: string) {
  const res = await api.get<{ events: PlatformMachineEvent[] }>(
    endpoints.maquinetas.registry.events(id),
  );
  return res.events ?? [];
}

export async function listPlatformSerials(
  api: ApiClient,
  tag: string,
): Promise<PlatformSerial[]> {
  const res = await api.get<{ serials: PlatformSerial[] }>(
    endpoints.maquinetas.serials(tag),
  );
  return res.serials ?? [];
}
