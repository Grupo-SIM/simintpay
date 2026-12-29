import { createHmac, timingSafeEqual } from 'node:crypto';

/** Arquivo de uma venda, baixado por link quando não cabe (ou não é aceito) como anexo. */
export type DeliveryDownload = {
  transactionId: string;
  fileUrl: string;
  fileName: string;
};

function sign(payload: string): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET não configurado');
  // O prefixo separa este uso dos demais tokens assinados com o mesmo segredo.
  return createHmac('sha256', secret)
    .update(`delivery-download:${payload}`)
    .digest();
}

export function deliveryDownloadToken(d: DeliveryDownload): string {
  const payload = Buffer.from(
    JSON.stringify([d.transactionId, d.fileUrl, d.fileName]),
  ).toString('base64url');
  return `${payload}.${sign(payload).toString('base64url')}`;
}

export function readDeliveryDownloadToken(
  token: string,
): DeliveryDownload | null {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  const given = Buffer.from(signature, 'base64url');
  const expected = sign(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  const [transactionId, fileUrl, fileName] = JSON.parse(
    Buffer.from(payload, 'base64url').toString(),
  ) as string[];
  return { transactionId, fileUrl, fileName };
}

export function deliveryDownloadUrl(d: DeliveryDownload): string {
  const base = (
    process.env.PUBLIC_API_URL || 'https://simpay-back.simintermediacoes.com'
  )
    .trim()
    .replace(/\/+$/, '');
  return `${base}/ofertas/public/entregas/${deliveryDownloadToken(d)}`;
}
