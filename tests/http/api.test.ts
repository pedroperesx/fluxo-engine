import { readFile } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/http/app.ts';
import { InMemoryFlowRepository, InMemorySessionRepository } from '../../src/infrastructure/memory-repositories.ts';
import { FakeHttpClient, FixedClock, SequentialIds } from '../support/fakes.ts';

const leadFlow = JSON.parse(await readFile(new URL('../../examples/lead.json', import.meta.url), 'utf8')) as unknown;

let app: FastifyInstance;

function setup(http = new FakeHttpClient()) {
  app = buildApp({
    flows: new InMemoryFlowRepository(),
    sessions: new InMemorySessionRepository(),
    ids: new SequentialIds(),
    clock: new FixedClock(),
    httpClient: http,
  });
  return app;
}

afterEach(async () => {
  await app.close();
});

const post = (url: string, payload?: unknown) => app.inject({ method: 'POST', url, ...(payload === undefined ? {} : { payload: payload as object }) });

describe('API', () => {
  it('conduz o fluxo de exemplo de ponta a ponta', async () => {
    const http = new FakeHttpClient({ status: 200, body: { score: 85 } });
    setup(http);

    expect((await post('/v1/flows', leadFlow)).statusCode).toBe(201);

    const start = await post('/v1/flows/qualificacao-lead/sessions', {});
    expect(start.statusCode).toBe(201);
    expect(start.json()).toMatchObject({
      sessionId: 'sessao-1',
      status: 'awaiting_reply',
      messages: [{ text: expect.stringContaining('2 perguntas') }, { text: 'Como você se chama?' }],
    });

    const nome = await post('/v1/sessions/sessao-1/replies', { text: 'Ana' });
    expect(nome.json().messages).toEqual([{ text: 'Prazer, Ana! Quantas pessoas trabalham na sua empresa?', choices: ['1-10', '11-50', '51+'] }]);

    const invalida = await post('/v1/sessions/sessao-1/replies', { text: 'muitas' });
    expect(invalida.json()).toMatchObject({ status: 'awaiting_reply', messages: [{ text: expect.stringContaining('Escolha uma das faixas') }] });

    const fim = await post('/v1/sessions/sessao-1/replies', { text: '51+' });
    expect(fim.json()).toEqual({
      sessionId: 'sessao-1',
      status: 'completed',
      messages: [{ text: 'Ana, um especialista vai falar com você hoje mesmo. 🚀' }],
    });
    expect(http.requests[0]?.body).toEqual({ nome: 'Ana', funcionarios: '51+', canal: 'site' });

    const estado = await app.inject({ method: 'GET', url: '/v1/sessions/sessao-1' });
    expect(estado.json()).toMatchObject({ status: 'completed', cursor: null, variables: { nome: 'Ana', score: '85' } });
  });

  it('webhook fora do ar leva ao fallback do exemplo', async () => {
    setup(new FakeHttpClient(new Error('ECONNREFUSED')));
    await post('/v1/flows', leadFlow);
    await post('/v1/flows/qualificacao-lead/sessions');
    await post('/v1/sessions/sessao-1/replies', { text: 'Ana' });
    const fim = await post('/v1/sessions/sessao-1/replies', { text: '1-10' });
    expect(fim.json().messages).toEqual([{ text: 'Obrigado, Ana! Nossa equipe vai entrar em contato.' }]);
  });

  it('fluxo inválido → 422 com a lista de problemas', async () => {
    setup();
    const response = await post('/v1/flows', { id: 'x', name: 'X', start: 'a', blocks: { a: { type: 'message', text: 'oi', next: 'b' } } });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toEqual({
      error: {
        code: 'FLOW_INVALID',
        message: 'Fluxo inválido',
        details: [{ path: 'blocks.a.next', message: 'aponta para bloco inexistente "b"' }],
      },
    });
  });

  it('fluxo duplicado → 409', async () => {
    setup();
    await post('/v1/flows', leadFlow);
    expect((await post('/v1/flows', leadFlow)).statusCode).toBe(409);
  });

  it.each([
    ['GET', '/v1/flows/nao-existe', 'FLOW_NOT_FOUND'],
    ['POST', '/v1/flows/nao-existe/sessions', 'FLOW_NOT_FOUND'],
    ['GET', '/v1/sessions/nao-existe', 'SESSION_NOT_FOUND'],
  ] as const)('%s %s → 404 %s', async (method, url, code) => {
    setup();
    const response = await app.inject({ method, url });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe(code);
  });

  it('resposta para sessão finalizada → 409', async () => {
    setup();
    await post('/v1/flows', { id: 'curto', name: 'C', start: 'f', blocks: { f: { type: 'end', text: 'tchau' } } });
    await post('/v1/flows/curto/sessions');
    const response = await post('/v1/sessions/sessao-1/replies', { text: 'oi' });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('SESSION_NOT_AWAITING');
  });

  it.each([
    ['corpo sem text', { foo: 1 }],
    ['text vazio', { text: '' }],
    ['text não-string', { text: 42 }],
  ])('reply com %s → 400 VALIDATION', async (_case, payload) => {
    setup();
    const response = await post('/v1/sessions/qualquer/replies', payload);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION');
  });

  it('JSON malformado → 400 no formato padrão', async () => {
    setup();
    const response = await app.inject({
      method: 'POST',
      url: '/v1/flows',
      headers: { 'content-type': 'application/json' },
      payload: '{ não é json',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION');
  });

  it('variáveis iniciais precisam ser strings', async () => {
    setup();
    await post('/v1/flows', leadFlow);
    const response = await post('/v1/flows/qualificacao-lead/sessions', { variables: { canal: 1 } });
    expect(response.statusCode).toBe(400);
  });

  it('health', async () => {
    setup();
    expect((await app.inject({ method: 'GET', url: '/health' })).json()).toEqual({ status: 'ok' });
  });
});
