import type { Pixel, PixelSaveInput } from './types';

export const PIXEL_ID = /^[0-9]{5,25}$/;

/** Mesma regra do servidor; devolve a mensagem de erro ou null. */
export function validatePixel(
  input: PixelSaveInput,
  configured: boolean,
): string | null {
  if (!PIXEL_ID.test(input.pixelId.trim()))
    return 'O ID do pixel deve ter de 5 a 25 dígitos.';
  const token = input.capiToken.trim();
  if (!configured && !token)
    return 'Informe o token da API de Conversões para cadastrar o pixel.';
  if (token && !/^[A-Za-z0-9_|.-]{10,1024}$/.test(token))
    return 'Token da API de Conversões inválido.';
  return null;
}

export const emptyDraft = (pixel: Pixel | undefined): PixelSaveInput => ({
  pixelId: pixel?.pixelId ?? '',
  capiToken: '',
  isActive: pixel?.configured ? pixel.isActive : true,
});

export function parsePixel(value: unknown): Pixel {
  const row = value as Partial<Pixel> | null;
  if (
    !row ||
    typeof row !== 'object' ||
    !Number.isSafeInteger(row.version) ||
    typeof row.configured !== 'boolean'
  )
    throw new Error('Resposta de pixel inválida');
  return {
    version: row.version as number,
    pixelId: typeof row.pixelId === 'string' ? row.pixelId : null,
    configured: row.configured,
    tokenHint: typeof row.tokenHint === 'string' ? row.tokenHint : null,
    isActive: row.isActive === true,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null,
  };
}
