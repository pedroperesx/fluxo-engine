import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { HttpClient, HttpRequest, HttpResponse } from '../engine/ports.ts';

export type SafeHttpClientOptions = {
  timeoutMs: number;
  /** Só para desenvolvimento local. */
  allowPrivate: boolean;
  maxBodyBytes?: number;
  /** Injetável para testes; padrão: DNS do sistema. */
  resolve?: (hostname: string) => Promise<string[]>;
};

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

/**
 * Cliente HTTP para webhooks definidos por quem escreve o fluxo — ou seja, URLs não confiáveis.
 * Defesas: só http/https, sem hosts privados/loopback/link-local (inclusive após DNS),
 * sem seguir redirects (um 302 para 169.254.169.254 contornaria o bloqueio), timeout e
 * limite de tamanho do corpo.
 */
export class SafeHttpClient implements HttpClient {
  private readonly maxBodyBytes: number;
  private readonly resolve: (hostname: string) => Promise<string[]>;

  constructor(private readonly options: SafeHttpClientOptions) {
    this.maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
    this.resolve =
      options.resolve ?? (async (hostname) => (await lookup(hostname, { all: true })).map((entry) => entry.address));
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    const url = await this.assertAllowed(request.url);
    const hasBody = request.body !== undefined && request.method !== 'GET';

    const response = await fetch(url, {
      method: request.method,
      headers: { ...(hasBody ? { 'content-type': 'application/json' } : {}), ...request.headers },
      ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
      redirect: 'manual',
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      throw new Error(`redirect não permitido (status ${response.status})`);
    }

    const text = await readLimited(response, this.maxBodyBytes);
    return { status: response.status, body: parseBody(text) };
  }

  private async assertAllowed(raw: string): Promise<URL> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error(`URL inválida: ${raw}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`protocolo não permitido: ${url.protocol}`);
    }
    if (url.username || url.password) throw new Error('credenciais na URL não são permitidas');
    if (this.options.allowPrivate) return url;

    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
      throw new Error('destino bloqueado: localhost');
    }
    const addresses = isIP(hostname) ? [hostname] : await this.resolve(hostname);
    if (addresses.length === 0) throw new Error(`host sem endereço: ${hostname}`);
    const blocked = addresses.find(isBlockedAddress);
    if (blocked) throw new Error(`destino bloqueado: ${hostname} resolve para endereço interno ${blocked}`);
    return url;
  }
}

/** `true` para endereços que nunca devem ser alvo de webhook: privados, loopback, link-local, etc. */
export function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isBlockedIPv4(address);
  if (version === 6) return isBlockedIPv6(address.toLowerCase());
  return true; // não é IP: na dúvida, bloqueia
}

function isBlockedIPv4(address: string): boolean {
  const [a = 0, b = 0] = address.split('.').map(Number);
  return (
    a === 0 || // "this network"
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, metadados de nuvem
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) || // 192.0.0.0/24 e 192.0.2.0/24 (reservados/doc)
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast e reservados
  );
}

function isBlockedIPv6(address: string): boolean {
  if (address === '::' || address === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped?.[1]) return isBlockedIPv4(mapped[1]);
  if (address.startsWith('::ffff:')) return true; // forma hexadecimal de IPv4 mapeado: bloqueia
  const first = Number.parseInt(address.split(':')[0] || '0', 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 (unique local)
    (first & 0xffc0) === 0xfe80 || // fe80::/10 (link-local)
    (first & 0xff00) === 0xff00 // multicast
  );
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(`resposta maior que ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseBody(text: string): unknown {
  if (text === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
