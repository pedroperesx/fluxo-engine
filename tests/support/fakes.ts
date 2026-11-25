import type { Clock, EngineServices, HttpClient, HttpRequest, HttpResponse } from '../../src/engine/ports.ts';

type Programmed = HttpResponse | Error;

/** Cliente HTTP programável: responde em ordem e registra as requisições recebidas. */
export class FakeHttpClient implements HttpClient {
  readonly requests: HttpRequest[] = [];
  private readonly queue: Programmed[];

  constructor(...responses: Programmed[]) {
    this.queue = responses;
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const next = this.queue.shift();
    if (next === undefined) throw new Error('FakeHttpClient: nenhuma resposta programada');
    if (next instanceof Error) throw next;
    return next;
  }
}

export class FixedClock implements Clock {
  constructor(private current = new Date('2026-01-01T12:00:00.000Z')) {}
  now(): Date {
    return this.current;
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** Gera ids previsíveis: `sessao-1`, `sessao-2`, ... */
export class SequentialIds {
  private counter = 0;
  next(): string {
    this.counter += 1;
    return `sessao-${this.counter}`;
  }
}

export function services(httpClient: HttpClient = new FakeHttpClient()): EngineServices {
  return { httpClient, clock: new FixedClock() };
}
