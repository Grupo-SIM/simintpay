import type { ApiClient } from '@/services/api/api.client';
import { parsePixel } from './pixels';
import type { Pixel, PixelRoles, PixelSaveInput } from './types';

export async function getPixel(api: ApiClient, path: string): Promise<Pixel> {
  const response = await api.get<{ data: unknown }>(path, {
    cache: 'no-store',
  });
  return parsePixel(response?.data);
}

export async function savePixel(
  api: ApiClient,
  path: string,
  version: number,
  input: PixelSaveInput,
): Promise<Pixel> {
  const response = await api.put<{ data: unknown }>(path, {
    version,
    pixelId: input.pixelId.trim(),
    capiToken: input.capiToken.trim(),
  });
  return parsePixel(response?.data);
}

/** Apaga o pixel e o token; a versão vista evita remover o que outra sessão alterou. */
export async function removePixel(
  api: ApiClient,
  path: string,
  version: number,
): Promise<Pixel> {
  const response = await api.delete<{ data: unknown }>(
    `${path}?version=${version}`,
  );
  return parsePixel(response?.data);
}

/** Papéis do usuário na plataforma/oferta; 403 quando ele não participa. */
export async function getPixelRoles(
  api: ApiClient,
  path: string,
): Promise<PixelRoles> {
  const response = await api.get<{
    data: {
      affiliate?: { pixel: unknown } | null;
      coproducer?: { pixel: unknown } | null;
    };
  }>(path, { cache: 'no-store' });
  const data = response?.data;
  return {
    affiliate: data?.affiliate
      ? { pixel: parsePixel(data.affiliate.pixel) }
      : null,
    coproducer: data?.coproducer
      ? { pixel: parsePixel(data.coproducer.pixel) }
      : null,
  };
}
