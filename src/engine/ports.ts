import type { Flow } from './flow-schema.ts';
import type { SessionState } from './session.ts';

/**
 * Portas: tudo que o domínio precisa do mundo externo. Implementações vivem em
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

export interface IdGenerator {
  next(): string;
}

export interface FlowRepository {
  get(id: string): Promise<Flow | undefined>;
  /** Lança `FLOW_ALREADY_EXISTS` se o id já existe (fluxos são imutáveis no MVP). */
  create(flow: Flow): Promise<void>;
}

export interface SessionRepository {
  get(id: string): Promise<SessionState | undefined>;
  save(session: SessionState): Promise<void>;
}

export type EngineServices = {
  httpClient: HttpClient;
  clock: Clock;
};
