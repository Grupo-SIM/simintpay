import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createApiClient,
  getDefaultApiBaseUrl,
} from '@/services/api/api.client';
import {
  assignPlatformMachine,
  createPlatformMachine,
  listPlatformMachineEvents,
  listPlatformMachines,
  listPlatformSerials,
  releasePlatformMachine,
  retirePlatformMachine,
} from '../services/maquinetas.service';
import type { ListPlatformMachinesParams } from '../types/maquinetas.types';

function makeApiClient() {
  return createApiClient({
    baseUrl: getDefaultApiBaseUrl(),
    getToken: () => localStorage.getItem('access_token'),
  });
}

const KEY = 'platform-machine-registry';

export function usePlatformMachines(params: ListPlatformMachinesParams) {
  return useQuery({
    queryKey: [KEY, 'list', params],
    queryFn: () => listPlatformMachines(makeApiClient(), params),
  });
}

export function usePlatformMachineEvents(id: string | null) {
  return useQuery({
    queryKey: [KEY, 'events', id],
    enabled: !!id,
    queryFn: () => listPlatformMachineEvents(makeApiClient(), id!),
  });
}

export function usePlatformSerials(tag: string) {
  return useQuery({
    queryKey: [KEY, 'serials', tag],
    queryFn: () => listPlatformSerials(makeApiClient(), tag),
    staleTime: 60 * 1000,
  });
}

/** Every write refreshes the list and the history, since versions and events change. */
export function usePlatformMachineActions() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: [KEY] });
  return {
    create: useMutation({
      mutationFn: (body: { serial: string; note?: string }) =>
        createPlatformMachine(makeApiClient(), body),
      onSuccess: refresh,
    }),
    assign: useMutation({
      mutationFn: (v: {
        id: string;
        platformTag: string;
        reassign?: boolean;
        version: number;
      }) =>
        assignPlatformMachine(makeApiClient(), v.id, {
          platformTag: v.platformTag,
          reassign: v.reassign,
          version: v.version,
        }),
      onSuccess: refresh,
    }),
    release: useMutation({
      mutationFn: (v: { id: string; version: number }) =>
        releasePlatformMachine(makeApiClient(), v.id, { version: v.version }),
      onSuccess: refresh,
    }),
    retire: useMutation({
      mutationFn: (v: { id: string; version: number }) =>
        retirePlatformMachine(makeApiClient(), v.id, { version: v.version }),
      onSuccess: refresh,
    }),
  };
}
