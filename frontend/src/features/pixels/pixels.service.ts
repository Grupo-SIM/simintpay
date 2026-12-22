import type { ApiClient } from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import { parsePixel } from './pixels';
import type {
  MyPixelPlatform,
  Pixel,
  PixelAffiliate,
  PixelSaveInput,
} from './types';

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
    isActive: input.isActive,
  });
  return parsePixel(response?.data);
}

export async function getPixelAffiliates(
  api: ApiClient,
  platformId: string,
): Promise<PixelAffiliate[]> {
  const response = await api.get<{
    data: {
      affiliates: (Omit<PixelAffiliate, 'pixel'> & { pixel: unknown })[];
    };
  }>(endpoints.pixels.codes(platformId), { cache: 'no-store' });
  return (response?.data?.affiliates ?? []).map((row) => ({
    code: row.code,
    name: row.name,
    pixel: parsePixel(row.pixel),
  }));
}

export async function getMyPixels(api: ApiClient): Promise<MyPixelPlatform[]> {
  const response = await api.get<{
    data: {
      platforms: (Omit<MyPixelPlatform, 'pixel'> & { pixel: unknown })[];
    };
  }>(endpoints.pixels.mine, { cache: 'no-store' });
  return (response?.data?.platforms ?? []).map((row) => ({
    ...row,
    pixel: parsePixel(row.pixel),
  }));
}
