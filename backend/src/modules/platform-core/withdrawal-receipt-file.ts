import { NotFoundException, StreamableFile } from '@nestjs/common';
import type { StorageService } from '../../infrastructure/storage/storage.service';

const RECEIPT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

/** Streams a stored withdrawal receipt; missing files and unexpected types answer 404. */
export async function withdrawalReceiptFile(
  storage: Pick<StorageService, 'getReceiptBufferByStoredUrl'>,
  url: string,
) {
  const unavailable = () =>
    new NotFoundException('Comprovante não disponível para este saque');
  const out = await storage.getReceiptBufferByStoredUrl(url).catch(() => {
    throw unavailable();
  });
  const type = out.contentType.split(';')[0].trim().toLowerCase();
  if (!RECEIPT_TYPES.has(type)) throw unavailable();
  return new StreamableFile(out.buffer, {
    type,
    disposition: 'inline; filename="comprovante"',
  });
}
