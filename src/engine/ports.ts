/**
 * Portas: tudo que o motor precisa do mundo externo. Implementações vivem em
 * `infrastructure/` (produção) e `tests/support/` (fakes determinísticos).
 */

export type HttpRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: unknown;
};

export type HttpResponse = { status: number; body: unknown };

export interface HttpClient {
  /** Rejeita com erro em falha de rede, timeout ou destino bloqueado. Status HTTP volta normalmente. */
  request(request: HttpRequest): Promise<HttpResponse>;
}

export interface Clock {
  now(): Date;
}

export type EngineServices = {
  httpClient: HttpClient;
  clock: Clock;
};
