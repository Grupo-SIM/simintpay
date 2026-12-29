import { beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderAccessEmail } from '../../infrastructure/email/access-email-template';
import { DeliveryDownloadController } from './delivery-download.controller';
import {
  deliveryDownloadToken,
  readDeliveryDownloadToken,
} from './delivery-download';
import { deliveryUploadOptions, withDeliveryUpload } from './delivery-upload';
import {
  loadDeliveryFiles,
  MAX_EMAIL_ATTACHMENTS_BYTES,
  sendLinkDelivery,
} from './offer-delivery';

const file = {
  transactionId: 'tx-1',
  fileUrl: 'https://gw/b/livro.epub',
  fileName: 'livro.epub',
};

beforeAll(() => {
  process.env.JWT_SECRET = 'test-secret';
});

describe('arquivos de entrega', () => {
  test('o upload aceita qualquer formato, até 100 MB', () => {
    expect(deliveryUploadOptions).not.toHaveProperty('fileFilter');
    expect(deliveryUploadOptions.limits.fileSize).toBe(100 * 1024 * 1024);
  });

  test('os temporários são apagados também quando o envio falha', async () => {
    const path = join(tmpdir(), `delivery-${crypto.randomUUID()}`);
    writeFileSync(path, 'x');
    await expect(
      withDeliveryUpload([{ path } as never], async () => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(existsSync(path)).toBe(false);
  });

  test('anexa o que cabe; grandes e bloqueados vão por link sem serem baixados', async () => {
    const fetched: string[] = [];
    const storage: any = {
      getReceiptBufferByStoredUrl: async (url: string) => {
        fetched.push(url);
        return { buffer: Buffer.from('conteudo') };
      },
    };
    const { attachments, downloads } = await loadDeliveryFiles(
      storage,
      [
        { fileName: 'a.epub', fileUrl: 'a', fileSize: 8 },
        {
          fileName: 'b.pdf',
          fileUrl: 'b',
          fileSize: MAX_EMAIL_ATTACHMENTS_BYTES,
        },
        { fileName: 'c.zip', fileUrl: 'c', fileSize: 8 },
      ],
      'tx-1',
    );
    expect(attachments.map((a) => a.filename)).toEqual(['a.epub']);
    expect(downloads.map((d) => d.fileName)).toEqual(['b.pdf', 'c.zip']);
    expect(fetched).toEqual(['a']);
  });

  test('arquivo antigo sem tamanho gravado também respeita o limite', async () => {
    const storage: any = {
      getReceiptBufferByStoredUrl: async () => ({
        buffer: Buffer.alloc(MAX_EMAIL_ATTACHMENTS_BYTES + 1),
      }),
    };
    const r = await loadDeliveryFiles(
      storage,
      [{ fileName: 'a.pdf', fileUrl: 'a' }],
      'tx-1',
    );
    expect(r.attachments).toHaveLength(0);
    expect(r.downloads).toHaveLength(1);
  });

  test('entrega só com arquivo grande ainda envia e-mail, com o link', async () => {
    const sent: any[] = [];
    await sendLinkDelivery(
      {
        email: { sendEbookAccessEmail: async (i: any) => sent.push(i) } as any,
        storage: {} as any,
      },
      { email: 'a@x.com', name: null, transactionId: 'tx-1' },
      {
        kind: 'MAIN',
        title: 'Livro',
        body: null,
        redirectUrl: null,
        files: [{ fileName: 'a.mobi', fileUrl: 'a', fileSize: 50 * 1024 ** 2 }],
        items: [],
      },
    );
    expect(sent[0].downloads[0].fileName).toBe('a.mobi');
  });

  test('o e-mail escapa o nome do arquivo', () => {
    const { html } = renderAccessEmail({
      customerName: 'A',
      title: 'T',
      body: 'B',
      logoSrc: '',
      attachmentNames: ['<b>x'],
      downloads: [{ fileName: '<i>y', url: 'https://x/y' }],
    });
    expect(html).not.toContain('<b>x');
    expect(html).not.toContain('<i>y');
    expect(html).toContain('href="https://x/y"');
  });
});

describe('link de download', () => {
  test('token adulterado é recusado', () => {
    const token = deliveryDownloadToken(file);
    expect(readDeliveryDownloadToken(token)).toEqual(file);
    const [, signature] = token.split('.');
    const forged = Buffer.from('["tx-1","https://gw/b/outro","x"]').toString(
      'base64url',
    );
    expect(readDeliveryDownloadToken(`${forged}.${signature}`)).toBeNull();
    expect(readDeliveryDownloadToken('lixo')).toBeNull();
  });

  test('redireciona a venda paga e nega a estornada', async () => {
    const run = async (status: string) => {
      const redirects: string[] = [];
      const controller = new DeliveryDownloadController(
        { transaction: { findUnique: async () => ({ status }) } } as never,
        { signedDownloadUrl: async () => 'https://signed' } as never,
      );
      await controller.download(deliveryDownloadToken(file), {
        setHeader: () => {},
        redirect: (u: string) => redirects.push(u),
      } as never);
      return redirects;
    };
    expect(await run('COMPLETED')).toEqual(['https://signed']);
    await expect(run('REFUNDED')).rejects.toThrow('Arquivo não encontrado');
  });
});
