import type { Logger } from '@nestjs/common';
import type {
  EmailAttachment,
  EmailService,
} from '../../infrastructure/email/email.service';
import { DEFAULT_ACCESS_EMAIL_BODY } from '../../infrastructure/email/access-email-template';
import type { StorageService } from '../../infrastructure/storage/storage.service';
import { deliveryDownloadUrl } from './delivery-download';

/** Item comprado numa transação de link — enviado aos webhooks para a plataforma saber o que liberar. */
export type PurchasedItem = {
  tipo: 'PRINCIPAL' | 'ORDER_BUMP' | 'UPSELL' | 'DOWNSELL';
  offerId?: string;
  /** Produto vendido (ausente em vendas anteriores aos produtos). */
  produtoId?: string;
  titulo: string;
  valor: number;
};

/**
 * Material a entregar por e-mail para uma transação aprovada.
 * - MAIN: produto do link + order bumps marcados (um e-mail só).
 * - OFFER: apenas o upsell/downsell comprado — nunca reenvia o material do produto principal.
 */
export type LinkDelivery = {
  kind: 'MAIN' | 'OFFER';
  title: string;
  body: string | null;
  redirectUrl: string | null;
  /** Todos os acessos configurados, um por produto (sem repetir URL). Com mais de um, o e-mail traz um botão para cada. */
  redirects?: { title: string; url: string }[];
  files: { fileName: string; fileUrl: string; fileSize?: number }[];
  items: PurchasedItem[];
};

const DEFAULT_BODY = DEFAULT_ACCESS_EMAIL_BODY;

/**
 * Soma máxima dos anexos de um e-mail. Em base64 vira ~24,6 MB, abaixo dos 25 MB que os
 * provedores comuns aceitam; o que não cabe vai por link.
 */
export const MAX_EMAIL_ATTACHMENTS_BYTES = 18 * 1024 * 1024;

/** Extensões que os provedores de e-mail recusam como anexo (a mensagem inteira voltaria). */
const BLOCKED_ATTACHMENT =
  /\.(ade|adp|apk|appx|bat|cab|chm|cmd|com|cpl|dll|dmg|exe|hta|ins|iso|isp|jar|js|jse|lib|lnk|mde|msc|msi|msix|msp|mst|nsh|pif|ps1|rar|scr|sct|shb|sys|vb|vbe|vbs|vhd|vxd|wsc|wsf|wsh|xll|zip|7z)$/i;

/** Separa os arquivos entre anexos e links de download, na ordem recebida. */
export async function loadDeliveryFiles(
  storage: StorageService | undefined,
  files: LinkDelivery['files'],
  transactionId: string,
) {
  const attachments: EmailAttachment[] = [];
  const downloads: { fileName: string; url: string }[] = [];
  if (!storage) return { attachments, downloads };
  let total = 0;
  for (const f of files) {
    const fileName = f.fileName.replace(/^[a-f0-9]{64}-/, '');
    const fits = (size: number) => total + size <= MAX_EMAIL_ATTACHMENTS_BYTES;
    if (!BLOCKED_ATTACHMENT.test(fileName) && fits(f.fileSize ?? 0)) {
      const { buffer } = await storage.getReceiptBufferByStoredUrl(f.fileUrl);
      // Arquivos antigos não têm o tamanho gravado: confere o real.
      if (fits(buffer.length)) {
        total += buffer.length;
        attachments.push({ filename: fileName, content: buffer });
        continue;
      }
    }
    downloads.push({
      fileName,
      url: deliveryDownloadUrl({ transactionId, fileUrl: f.fileUrl, fileName }),
    });
  }
  return { attachments, downloads };
}

/**
 * Envia o e-mail de entrega. Mantém o comportamento original do link (mensagem personalizada,
 * só arquivos ou só redirect) e sempre manda e-mail próprio para upsell/downsell com material.
 */
export async function sendLinkDelivery(
  deps: { email: EmailService; storage?: StorageService; logger?: Logger },
  to: { email: string; name: string | null; transactionId: string },
  d: LinkDelivery,
): Promise<boolean> {
  if (!d.body && d.files.length === 0 && !d.redirectUrl) {
    deps.logger?.warn(
      `[LinkDelivery] ${d.kind} sem material configurado, nada enviado (tx=${to.transactionId}, itens=${d.items.length})`,
    );
    return false;
  }
  const { attachments, downloads } = await loadDeliveryFiles(
    deps.storage,
    d.files,
    to.transactionId,
  );
  const customerName = to.name ?? 'Cliente';

  const multiRedirect = (d.redirects?.length ?? 0) > 1;
  if (d.body || d.kind === 'OFFER' || multiRedirect || downloads.length) {
    await deps.email.sendEbookAccessEmail({
      to: to.email,
      customerName,
      title: d.title,
      body: d.body ?? DEFAULT_BODY,
      redirectUrl: d.redirectUrl,
      ...(multiRedirect ? { redirectLinks: d.redirects } : {}),
      attachments,
      ...(downloads.length ? { downloads } : {}),
    });
  } else if (attachments.length > 0) {
    await deps.email.sendPaymentLinkFiles({
      to: to.email,
      customerName,
      linkTitle: d.title,
      attachments,
      redirectUrl: d.redirectUrl,
    });
  } else if (d.redirectUrl) {
    await deps.email.sendPaymentLinkConfirmation({
      to: to.email,
      customerName,
      linkTitle: d.title,
      redirectUrl: d.redirectUrl,
    });
  }
  deps.logger?.log(
    `[LinkDelivery] ${d.kind} entregue para ${to.email} (tx=${to.transactionId}, itens=${d.items.length})`,
  );
  return true;
}

export { DEFAULT_BODY as DEFAULT_DELIVERY_BODY };
