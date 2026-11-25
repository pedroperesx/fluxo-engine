import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isBlockedAddress, SafeHttpClient } from '../../src/infrastructure/safe-http-client.ts';

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.10', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1',
    '::ffff:7f00:1', 'nao-e-ip',
  ])('bloqueia %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])('permite %s', (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

const client = (resolve: (host: string) => Promise<string[]>) =>
  new SafeHttpClient({ timeoutMs: 1000, allowPrivate: false, resolve });

describe('SafeHttpClient — validação de destino', () => {
  it.each([
    ['protocolo file:', 'file:///etc/passwd', /protocolo não permitido/],
    ['localhost', 'http://localhost:8080/', /localhost/],
    ['IP literal de metadados', 'http://169.254.169.254/latest/', /bloqueado/],
    ['IPv6 loopback', 'http://[::1]/', /bloqueado/],
    ['credenciais na URL', 'https://user:senha@exemplo.com/', /credenciais/],
    ['URL inválida', 'não é url', /URL inválida/],
  ])('recusa %s', async (_case, url, message) => {
    await expect(client(async () => ['8.8.8.8']).request({ method: 'GET', url, headers: {} })).rejects.toThrow(message);
  });

  it('recusa host público que resolve para IP interno (DNS)', async () => {
    const request = client(async () => ['8.8.8.8', '10.0.0.5']).request({ method: 'GET', url: 'https://interno.exemplo.com', headers: {} });
    await expect(request).rejects.toThrow(/resolve para endereço interno 10.0.0.5/);
  });
});

describe('SafeHttpClient — requisições reais (servidor local, allowPrivate)', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: 'http://169.254.169.254/' }).end();
        return;
      }
      if (req.url === '/grande') {
        res.end('x'.repeat(2048));
        return;
      }
      if (req.url === '/lento') return; // nunca responde
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ method: req.method, contentType: req.headers['content-type'] ?? null, recebido: body ? JSON.parse(body) : null }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const local = new SafeHttpClient({ timeoutMs: 300, allowPrivate: true, maxBodyBytes: 1024 });

  it('envia JSON e devolve corpo parseado', async () => {
    const response = await local.request({ method: 'POST', url: `${base}/eco`, headers: {}, body: { a: 1 } });
    expect(response).toEqual({ status: 200, body: { method: 'POST', contentType: 'application/json', recebido: { a: 1 } } });
  });

  it('não segue redirects', async () => {
    await expect(local.request({ method: 'GET', url: `${base}/redirect`, headers: {} })).rejects.toThrow(/redirect não permitido/);
  });

  it('respeita o limite de tamanho do corpo', async () => {
    await expect(local.request({ method: 'GET', url: `${base}/grande`, headers: {} })).rejects.toThrow(/maior que 1024 bytes/);
  });

  it('aplica timeout', async () => {
    await expect(local.request({ method: 'GET', url: `${base}/lento`, headers: {} })).rejects.toThrow(/timeout/i);
  });
});
