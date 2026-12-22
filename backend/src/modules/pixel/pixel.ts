import { BadRequestException } from '@nestjs/common';

export type PixelLevel = 'platform' | 'offer' | 'affiliate';

/** Input of a PUT: `capiToken` blank on an edit keeps the stored one. */
export type PixelInput = {
  version: number;
  pixelId: string;
  capiToken: string | null;
  isActive: boolean;
};

const PIXEL_ID = /^[0-9]{5,25}$/;
const TOKEN = /^[A-Za-z0-9_|.-]{10,1024}$/;

export const platformKey = (platformId: string) => `platform:${platformId}`;
export const offerKey = (offerId: string) => `offer:${offerId}`;
export const affiliateKey = (platformId: string, userId: string) =>
  `affiliate:${platformId}:${userId}`;

/** Display-only hint of a token (`••••abcd`); never enough to rebuild it. */
export function tokenHint(token: string): string {
  return `••••${token.slice(-4)}`;
}

export function validatePixelInput(body: unknown): PixelInput {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Configuração de pixel inválida');
  const row = body as Record<string, unknown>;
  if (!Number.isSafeInteger(row.version) || (row.version as number) < 0)
    throw new BadRequestException('Versão inválida');
  const pixelId = typeof row.pixelId === 'string' ? row.pixelId.trim() : '';
  if (!PIXEL_ID.test(pixelId))
    throw new BadRequestException(
      'ID do pixel inválido: use de 5 a 25 dígitos',
    );
  let capiToken: string | null = null;
  if (row.capiToken !== undefined && row.capiToken !== null) {
    if (typeof row.capiToken !== 'string')
      throw new BadRequestException('Token da API de Conversões inválido');
    const trimmed = row.capiToken.trim();
    if (trimmed) {
      if (!TOKEN.test(trimmed))
        throw new BadRequestException('Token da API de Conversões inválido');
      capiToken = trimmed;
    }
  }
  const isActive = row.isActive ?? true;
  if (typeof isActive !== 'boolean')
    throw new BadRequestException('Situação do pixel inválida');
  return { version: row.version as number, pixelId, capiToken, isActive };
}

/** What a session read exposes: never the token, only whether one is stored and its hint. */
export type PixelView = {
  version: number;
  pixelId: string | null;
  configured: boolean;
  tokenHint: string | null;
  isActive: boolean;
  updatedAt: string | null;
};

export function presentPixel(
  row: {
    version: number;
    pixelId: string;
    tokenHint: string;
    isActive: boolean;
    updatedAt: Date;
  } | null,
): PixelView {
  return row
    ? {
        version: row.version,
        pixelId: row.pixelId,
        configured: true,
        tokenHint: row.tokenHint,
        isActive: row.isActive,
        updatedAt: row.updatedAt.toISOString(),
      }
    : {
        version: 0,
        pixelId: null,
        configured: false,
        tokenHint: null,
        isActive: false,
        updatedAt: null,
      };
}
