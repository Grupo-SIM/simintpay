import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { diskStorage } from 'multer';
import {
  MAX_FULFILLMENT_FILE_BYTES,
  MAX_FULFILLMENT_FILES,
} from './offer-fulfillment';

/**
 * Upload dos arquivos de entrega: qualquer tipo, em disco temporário (10 arquivos de 100 MB não
 * cabem em memória). O multer apaga os temporários quando ele mesmo recusa o envio.
 */
export const deliveryUploadOptions = {
  storage: diskStorage({ destination: tmpdir() }),
  limits: {
    fileSize: MAX_FULFILLMENT_FILE_BYTES,
    files: MAX_FULFILLMENT_FILES,
  },
};

/** Executa `run` e apaga os temporários do envio, com sucesso ou falha. */
export async function withDeliveryUpload<T>(
  files: Express.Multer.File[] | undefined,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } finally {
    await Promise.allSettled(
      (files ?? []).flatMap((f) =>
        f.path ? [rm(f.path, { force: true })] : [],
      ),
    );
  }
}
