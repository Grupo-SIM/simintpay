import type { ApiClient } from '@/services/api/api.client';
import { parsePixel } from './pixels';
import type {
  ParticipatingOffer,
  Pixel,
  PixelRole,
  PixelPerson,
  PixelRoles,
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

/** Envia um PageView de exemplo com o código de teste da Meta (não salvo). */
export async function sendTestPixelEvent(
  api: ApiClient,
  path: string,
  testEventCode: string,
): Promise<{ ok: boolean; error?: string }> {
  const response = await api.post<{ data?: { ok?: boolean; error?: string } }>(
    `${path}/teste`,
    { testEventCode: testEventCode.trim() },
  );
  return {
    ok: Boolean(response?.data?.ok),
    error: response?.data?.error,
  };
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

/** Ofertas em que o usuário é afiliado e/ou coprodutor pela lista ou acordo da própria oferta. */
export async function getParticipatingOffers(
  api: ApiClient,
  path: string,
): Promise<ParticipatingOffer[]> {
  const response = await api.get<{
    data?: {
      offers?: { offerId?: unknown; name?: unknown; roles?: unknown }[];
    };
  }>(path, { cache: 'no-store' });
  return (response?.data?.offers ?? []).flatMap((offer) => {
    const roles = (Array.isArray(offer.roles) ? offer.roles : []).filter(
      (role): role is PixelRole =>
        role === 'affiliate' || role === 'coproducer',
    );
    return typeof offer.offerId === 'string' &&
      typeof offer.name === 'string' &&
      roles.length
      ? [{ offerId: offer.offerId, name: offer.name, roles }]
      : [];
  });
}

/** Estado do pixel das pessoas listadas no nível (dono/admin); um item por pessoa e papel. */
export async function getPixelPeople(
  api: ApiClient,
  path: string,
): Promise<PixelPerson[]> {
  const response = await api.get<{
    data?: { people?: Record<string, unknown>[] };
  }>(path, { cache: 'no-store' });
  return (response?.data?.people ?? []).flatMap((row) =>
    typeof row.ref === 'string' &&
    (row.role === 'affiliate' || row.role === 'coproducer') &&
    typeof row.configured === 'boolean'
      ? [
          {
            ref: row.ref,
            role: row.role,
            configured: row.configured,
            pixelId: typeof row.pixelId === 'string' ? row.pixelId : null,
            tokenHint: typeof row.tokenHint === 'string' ? row.tokenHint : null,
          },
        ]
      : [],
  );
}
