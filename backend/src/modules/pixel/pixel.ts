import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export type PixelLevel = 'platform' | 'offer' | 'coproducer' | 'affiliate';

/** Input of a PUT: `capiToken` blank on an edit keeps the stored one. A saved pixel is always active. */
export type PixelInput = {
  version: number;
  pixelId: string;
  capiToken: string | null;
};

const PIXEL_ID = /^[0-9]{5,25}$/;
const TOKEN = /^[A-Za-z0-9_|.-]{10,1024}$/;

export const platformKey = (platformId: string) => `platform:${platformId}`;
export const offerKey = (offerId: string) => `offer:${offerId}`;
export const coproducerKey = (platformId: string, userId: string) =>
  `coproducer:${platformId}:${userId}`;
export const coproducerOfferKey = (offerId: string, userId: string) =>
  `coproducer-offer:${offerId}:${userId}`;
export const affiliateOfferKey = (offerId: string, userId: string) =>
  `affiliate-offer:${offerId}:${userId}`;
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
  return { version: row.version as number, pixelId, capiToken };
}

/** What a session read exposes: never the token, only whether one is stored and its hint. */
export type PixelView = {
  version: number;
  pixelId: string | null;
  configured: boolean;
  tokenHint: string | null;
  updatedAt: string | null;
};

export function presentPixel(
  row: {
    version: number;
    pixelId: string;
    tokenHint: string;
    updatedAt: Date;
  } | null,
): PixelView {
  return row
    ? {
        version: row.version,
        pixelId: row.pixelId,
        configured: true,
        tokenHint: row.tokenHint,
        updatedAt: row.updatedAt.toISOString(),
      }
    : {
        version: 0,
        pixelId: null,
        configured: false,
        tokenHint: null,
        updatedAt: null,
      };
}

/** `?version=` of a DELETE: the saved version the caller saw. */
export function parseRemovalVersion(value: unknown): number {
  const version = typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isSafeInteger(version) || version < 1)
    throw new BadRequestException('Versão inválida');
  return version;
}

/** Self-service roles, by neutral path segment (ad blockers bar "afiliado" and "pixel"). */
export const selfRoles = {
  indicacao: 'affiliate',
  parceria: 'coproducer',
} as const;
export type SelfRole = (typeof selfRoles)[keyof typeof selfRoles];

/**
 * Opaque reference of a person inside the owner's people list: base64url SHA-256 of
 * `pessoa:<lowercase e-mail>`. The owner already sees those e-mails in the participations modal, so the
 * client derives the same reference locally and no e-mail or user id ever travels in a pixel route.
 */
export const personRef = (email: string) =>
  createHash('sha256')
    .update(`pessoa:${email.trim().toLowerCase()}`)
    .digest('base64url');

export const PERSON_REF = /^[A-Za-z0-9_-]{43}$/;
