/**
 * Regressões da revisão de 2026-11-24 (docs/reviews/2026-11-24-motor-mvp.md).
 * Cada teste reproduz um achado CONFIRMADO; o id no nome liga ao relatório.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { parseFlow } from '../src/engine/flow-schema.ts';
import { runFlow } from '../src/engine/run-flow.ts';
import { newSession } from '../src/engine/session.ts';
import { buildApp } from '../src/http/app.ts';
import { InMemoryFlowRepository, InMemorySessionRepository } from '../src/infrastructure/memory-repositories.ts';
import { FakeHttpClient, FixedClock, SequentialIds, services } from './support/fakes.ts';
import { flow } from './support/flow-builder.ts';

const start = (f: ReturnType<typeof flow>, variables: Record<string, string> = {}) =>
  newSession({ id: 's', flow: f, variables, now: new Date(0) });

describe('revisão 2026-11-24', () => {
  it('R1: set em ciclo que dobra a variável falha a sessão em vez de esgotar a memória', async () => {
    const f = flow({
      a: { type: 'set', variable: 'x', value: '{{x}}{{x}}', next: 'b' },
      b: { type: 'set', variable: 'y', value: '1', next: 'a' },
    });
    const result = await runFlow(f, start(f, { x: 'ab' }), {}, services());
    expect(result.session).toMatchObject({ status: 'failed', error: { code: 'VARIABLE_TOO_LARGE' } });
  });

  it('R1: resposta de webhook maior que o limite de variável segue onError', async () => {
    const huge = 'x'.repeat(70 * 1024);
    const f = flow({
      w: { type: 'webhook', url: 'https://e.com', saveAs: 'r', next: 'ok', onError: 'erro' },
      ok: { type: 'end', text: 'ok' },
      erro: { type: 'end', text: 'erro' },
    });
    const result = await runFlow(f, start(f), {}, services(new FakeHttpClient({ status: 200, body: huge })));
    expect(result.outbox).toEqual([{ text: 'erro' }]);
  });

  it('R2: valores interpolados na URL do webhook são codificados (sem path traversal/query injection)', async () => {
    const http = new FakeHttpClient({ status: 200, body: {} });
    const f = flow({ w: { type: 'webhook', method: 'GET', url: 'https://api.exemplo.com/leads/{{email}}?origem={{canal}}' } });
    await runFlow(f, start(f, { email: '../../admin?token=1#', canal: 'site&admin=true' }), {}, services(http));
    expect(http.requests[0]?.url).toBe(
      'https://api.exemplo.com/leads/..%2F..%2Fadmin%3Ftoken%3D1%23?origem=site%26admin%3Dtrue',
    );
  });

  it('R3: uma única chamada não dispara mais que MAX_WEBHOOKS_PER_RUN webhooks', async () => {
    const responses = Array.from({ length: 200 }, () => ({ status: 200, body: {} }));
    const http = new FakeHttpClient(...responses);
    const f = flow({ w: { type: 'webhook', url: 'https://e.com', next: 'w' } });
    const result = await runFlow(f, start(f), {}, services(http));
    expect(http.requests).toHaveLength(10);
    expect(result.session).toMatchObject({ status: 'failed', error: { code: 'WEBHOOK_LIMIT' } });
  });

  it('R4: webhook GET com body é recusado na validação (antes o body era descartado em silêncio)', () => {
    expect(() =>
      parseFlow({ id: 'x', name: 'x', start: 'w', blocks: { w: { type: 'webhook', method: 'GET', url: 'https://e.com', body: { a: 1 } } } }),
    ).toThrow(expect.objectContaining({ code: 'FLOW_INVALID' }));
  });

  describe('API', () => {
    let app: FastifyInstance;
    afterEach(async () => app.close());
    const make = () =>
      (app = buildApp({
        flows: new InMemoryFlowRepository(),
        sessions: new InMemorySessionRepository(),
        ids: new SequentialIds(),
        clock: new FixedClock(),
        httpClient: new FakeHttpClient(),
      }));

    it('R5: rota inexistente responde no formato padrão de erro', async () => {
      const response = await make().inject({ method: 'GET', url: '/nao-existe' });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Rota GET /nao-existe não existe' } });
    });

    it('R6: variáveis iniciais com nome inválido são recusadas (como nas variáveis do fluxo)', async () => {
      make();
      await app.inject({ method: 'POST', url: '/v1/flows', payload: { id: 'f', name: 'f', start: 'e', blocks: { e: { type: 'end' } } } });
      const response = await app.inject({ method: 'POST', url: '/v1/flows/f/sessions', payload: { variables: { 'nome com espaço': 'x' } } });
      expect(response.statusCode).toBe(400);
    });
  });
});
