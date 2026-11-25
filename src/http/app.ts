import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Env } from '../config/env.ts';
import type { HttpClient } from '../engine/ports.ts';
import { InMemoryFlowRepository, InMemorySessionRepository } from '../infrastructure/memory-repositories.ts';
import { SafeHttpClient } from '../infrastructure/safe-http-client.ts';
import { SystemClock, UuidGenerator } from '../infrastructure/system.ts';
import { ChatService, type ChatDeps } from '../modules/chat/chat-service.ts';
import { AppError } from '../shared/errors.ts';
import { errorHandler } from './error-handler.ts';
import { registerRoutes } from './routes.ts';

/** Composition root: o único lugar que conhece as implementações concretas das portas. */
export function createDeps(env: Pick<Env, 'WEBHOOK_TIMEOUT_MS' | 'WEBHOOK_ALLOW_PRIVATE'>, httpClient?: HttpClient): ChatDeps {
  return {
    flows: new InMemoryFlowRepository(),
    sessions: new InMemorySessionRepository(),
    ids: new UuidGenerator(),
    clock: new SystemClock(),
    httpClient: httpClient ?? new SafeHttpClient({ timeoutMs: env.WEBHOOK_TIMEOUT_MS, allowPrivate: env.WEBHOOK_ALLOW_PRIVATE }),
  };
}

export function buildApp(deps: ChatDeps, options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify({ bodyLimit: 256 * 1024, ...options });
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler((request) => {
    throw new AppError('NOT_FOUND', `Rota ${request.method} ${request.url} não existe`);
  });
  registerRoutes(app, new ChatService(deps));
  return app;
}
