import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:tls';
import { AtlasMailService } from '../../modules/atlas/services/atlas-mail.service';
import { EmailService } from './email.service';

// SMTP over TLS with a certificate nobody trusts, as an interceptor would present.
let server: Server;
let received = '';
const previous = { ...process.env };

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'smtp-tls-'));
  const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
  const made = Bun.spawnSync(
    `openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1 -keyout ${key} -out ${cert}`.split(
      ' ',
    ),
  );
  if (made.exitCode) throw new Error(made.stderr.toString());
  server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (socket) => {
      socket.on('error', () => undefined);
      socket.write('220 localhost\r\n');
      socket.on('data', (chunk) => {
        received += chunk.toString();
        socket.write(
          chunk.toString().startsWith('EHLO')
            ? '250-localhost\r\n250 AUTH PLAIN\r\n'
            : '535 no\r\n',
        );
      });
    },
  );
  server.on('tlsClientError', () => undefined);
  rmSync(dir, { recursive: true });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String((server.address() as AddressInfo).port),
    SMTP_SECURE: 'true',
    SMTP_USER: 'user@local.test',
    SMTP_PASSWORD: 'local-test',
    SMTP_FROM_EMAIL: 'user@local.test',
  });
});
afterAll(() => {
  server?.close();
  for (const name of Object.keys(process.env))
    if (name.startsWith('SMTP_')) delete process.env[name];
  Object.assign(process.env, previous);
});

for (const [name, service] of [
  ['SimIntPay', EmailService],
  ['Atlas', AtlasMailService],
] as const)
  test(`${name}: an untrusted SMTP certificate never receives the credentials`, async () => {
    received = '';
    const transport = (
      service.prototype as unknown as {
        createTransport(): { verify(): Promise<unknown> };
      }
    ).createTransport();
    await expect(transport.verify()).rejects.toThrow(/certificate/i);
    expect(received).toBe('');
  });
