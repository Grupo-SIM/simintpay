'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import type { ApiClient } from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import { personRef } from './pixels';
import { getPixelPeople } from './pixels.service';
import type { PixelPerson, PixelRole } from './types';

export type PersonPixel = {
  ref: string;
  roles: PixelRole[];
  /** Há pixel em algum dos papéis da pessoa neste nível. */
  configured: boolean;
};

/**
 * Estado do pixel Meta de cada pessoa do nível, para o dono/admin. Casa a lista do servidor com os
 * e-mails já exibidos no modal pela referência opaca; quem não consta no acordo salvo não aparece.
 */
export function usePixelPeople({
  api,
  userId,
  product,
  productId,
  emails,
}: {
  api: ApiClient;
  userId: string;
  product: 'plataformas' | 'ofertas';
  productId: string;
  emails: readonly string[];
}) {
  const query = useQuery({
    queryKey: ['pixel-people', userId, product, productId],
    queryFn: () =>
      getPixelPeople(api, endpoints.pixels.people(product, productId)),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
  });
  const joined = emails.join('\n');
  const [refs, setRefs] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let live = true;
    const list = joined ? joined.split('\n') : [];
    void Promise.all(
      list.map(async (e) => [e, await personRef(e)] as const),
    ).then(
      (pairs) => live && setRefs(new Map(pairs)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [joined]);
  const byRef = useMemo(() => {
    const map = new Map<string, PixelPerson[]>();
    for (const row of query.data ?? [])
      map.set(row.ref, [...(map.get(row.ref) ?? []), row]);
    return map;
  }, [query.data]);
  /** `email` já normalizado (`emailKey`). */
  const of = (email: string): PersonPixel | undefined => {
    const ref = refs.get(email);
    const rows = ref ? byRef.get(ref) : undefined;
    return ref && rows
      ? {
          ref,
          roles: rows.map((row) => row.role),
          configured: rows.some((row) => row.configured),
        }
      : undefined;
  };
  return { of, refetch: query.refetch, isError: query.isError };
}
