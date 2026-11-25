import { describe, expect, it } from 'vitest';
import type { Flow } from '../../src/engine/flow-schema.ts';
import { MAX_STEPS, runFlow } from '../../src/engine/run-flow.ts';
import { newSession, type SessionState } from '../../src/engine/session.ts';
import { AppError } from '../../src/shared/errors.ts';
import { FakeHttpClient, services } from '../support/fakes.ts';
import { flow } from '../support/flow-builder.ts';

const start = (f: Flow, variables?: Record<string, string>): SessionState =>
  newSession({ id: 's1', flow: f, now: new Date('2026-01-01T00:00:00Z'), ...(variables ? { variables } : {}) });

const texts = (outbox: Array<{ text: string }>) => outbox.map((message) => message.text);

describe('runFlow', () => {
  it('envia mensagens em sequência e pausa no ask', async () => {
    const f = flow({
      oi: { type: 'message', text: 'Olá!', next: 'nome' },
      nome: { type: 'ask', text: 'Qual seu nome?', saveAs: 'nome', next: 'tchau' },
      tchau: { type: 'end', text: 'Até mais, {{nome}}' },
    });

    const result = await runFlow(f, start(f), {}, services());

    expect(texts(result.outbox)).toEqual(['Olá!', 'Qual seu nome?']);
    expect(result.session).toMatchObject({ status: 'awaiting_reply', cursor: 'nome' });
  });

  it('retoma do ask, salva a resposta e continua', async () => {
    const f = flow({
      nome: { type: 'ask', text: 'Nome?', saveAs: 'nome', next: 'tchau' },
      tchau: { type: 'end', text: 'Até mais, {{nome}}' },
    });
    const paused = (await runFlow(f, start(f), {}, services())).session;

    const result = await runFlow(f, paused, { reply: '  Ana ' }, services());

    expect(texts(result.outbox)).toEqual(['Até mais, Ana']);
    expect(result.session).toMatchObject({ status: 'completed', cursor: null, variables: { nome: 'Ana' } });
  });

  it('com choices, aceita sem diferenciar maiúsculas e salva a opção canônica', async () => {
    const f = flow({
      plano: { type: 'ask', text: 'Plano?', saveAs: 'plano', choices: ['Básico', 'Pro'] },
    });
    const paused = (await runFlow(f, start(f), {}, services())).session;

    const result = await runFlow(f, paused, { reply: 'pro' }, services());

    expect(result.session.variables.plano).toBe('Pro');
    expect(result.session.status).toBe('completed');
  });

  it('com choices, resposta inválida reenvia retryText e continua aguardando', async () => {
    const f = flow({
      plano: { type: 'ask', text: 'Plano?', saveAs: 'plano', choices: ['Básico', 'Pro'], retryText: 'Escolha Básico ou Pro' },
    });
    const paused = (await runFlow(f, start(f), {}, services())).session;

    const result = await runFlow(f, paused, { reply: 'enterprise' }, services());

    expect(result.outbox).toEqual([{ text: 'Escolha Básico ou Pro', choices: ['Básico', 'Pro'] }]);
    expect(result.session).toMatchObject({ status: 'awaiting_reply', cursor: 'plano' });
    expect(result.session.variables).not.toHaveProperty('plano');
  });

  it('set renderiza template na variável', async () => {
    const f = flow({
      s: { type: 'set', variable: 'saudacao', value: 'Oi {{nome}}', next: 'm' },
      m: { type: 'message', text: '{{saudacao}}!' },
    });
    const result = await runFlow(f, start(f, { nome: 'Bia' }), {}, services());
    expect(texts(result.outbox)).toEqual(['Oi Bia!']);
  });

  it('condition segue o primeiro ramo verdadeiro, ou o else', async () => {
    const f = flow({
      c: {
        type: 'condition',
        branches: [
          { when: { var: 'idade', op: 'lt', value: '18' }, next: 'menor' },
          { when: { var: 'idade', op: 'exists' }, next: 'adulto' },
        ],
        else: 'sem-idade',
      },
      menor: { type: 'end', text: 'menor' },
      adulto: { type: 'end', text: 'adulto' },
      'sem-idade': { type: 'end', text: 'sem idade' },
    });

    const run = async (variables: Record<string, string>) =>
      texts((await runFlow(f, start(f, variables), {}, services())).outbox);

    expect(await run({ idade: '15' })).toEqual(['menor']);
    expect(await run({ idade: '40' })).toEqual(['adulto']);
    expect(await run({})).toEqual(['sem idade']);
  });

  it('condition sem ramo verdadeiro e sem else termina a sessão', async () => {
    const f = flow({ c: { type: 'condition', branches: [{ when: { var: 'x', op: 'exists' }, next: 'fim' }] }, fim: { type: 'end' } });
    const result = await runFlow(f, start(f), {}, services());
    expect(result.session.status).toBe('completed');
  });

  it('webhook envia requisição renderizada e salva o campo escolhido', async () => {
    const http = new FakeHttpClient({ status: 200, body: { data: { score: 87 } } });
    const f = flow({
      w: {
        type: 'webhook',
        url: 'https://api.exemplo.com/leads/{{email}}',
        headers: { 'x-origem': '{{canal}}' },
        body: { email: '{{email}}', tags: ['{{canal}}'] },
        saveAs: 'score',
        pick: 'data.score',
        next: 'm',
      },
      m: { type: 'message', text: 'score={{score}}' },
    });

    const result = await runFlow(f, start(f, { email: 'a@b.com', canal: 'site' }), {}, services(http));

    expect(http.requests).toEqual([
      {
        method: 'POST',
        url: 'https://api.exemplo.com/leads/a%40b.com', // valores na URL são codificados (revisão R2)
        headers: { 'x-origem': 'site' },
        body: { email: 'a@b.com', tags: ['site'] },
      },
    ]);
    expect(texts(result.outbox)).toEqual(['score=87']);
  });

  it('webhook sem pick salva o corpo inteiro como JSON', async () => {
    const http = new FakeHttpClient({ status: 200, body: { ok: true } });
    const f = flow({ w: { type: 'webhook', method: 'GET', url: 'https://e.com', saveAs: 'resp' } });
    const result = await runFlow(f, start(f), {}, services(http));
    expect(result.session.variables.resp).toBe('{"ok":true}');
  });

  it.each([
    ['erro de rede', new Error('ECONNREFUSED')],
    ['status >= 400', { status: 503, body: {} }],
  ])('webhook com %s segue onError', async (_case, response) => {
    const f = flow({
      w: { type: 'webhook', url: 'https://e.com', next: 'ok', onError: 'falha' },
      ok: { type: 'end', text: 'ok' },
      falha: { type: 'end', text: 'indisponível' },
    });
    const result = await runFlow(f, start(f), {}, services(new FakeHttpClient(response)));
    expect(texts(result.outbox)).toEqual(['indisponível']);
    expect(result.session.status).toBe('completed');
  });

  it('webhook com erro e sem onError falha a sessão com WEBHOOK_FAILED', async () => {
    const f = flow({ w: { type: 'webhook', url: 'https://e.com' } });
    const result = await runFlow(f, start(f), {}, services(new FakeHttpClient(new Error('timeout'))));
    expect(result.session).toMatchObject({
      status: 'failed',
      cursor: null,
      error: { code: 'WEBHOOK_FAILED', message: 'Webhook falhou: timeout' },
    });
  });

  it(`ciclo sem pausa falha com FLOW_STEP_LIMIT após ${MAX_STEPS} passos`, async () => {
    const f = flow({
      a: { type: 'set', variable: 'x', value: '1', next: 'b' },
      b: { type: 'set', variable: 'x', value: '2', next: 'a' },
    });
    const result = await runFlow(f, start(f), {}, services());
    expect(result.trace).toHaveLength(MAX_STEPS);
    expect(result.session).toMatchObject({ status: 'failed', error: { code: 'FLOW_STEP_LIMIT' } });
  });

  it('ciclo que passa por um ask é permitido (menu que volta)', async () => {
    const f = flow({
      menu: { type: 'ask', text: 'Menu', saveAs: 'op', choices: ['repetir', 'sair'], next: 'c' },
      c: { type: 'condition', branches: [{ when: { var: 'op', op: 'eq', value: 'repetir' }, next: 'menu' }], else: 'fim' },
      fim: { type: 'end' },
    });
    let session = (await runFlow(f, start(f), {}, services())).session;
    for (let i = 0; i < 3; i++) session = (await runFlow(f, session, { reply: 'repetir' }, services())).session;
    expect(session.status).toBe('awaiting_reply');
    session = (await runFlow(f, session, { reply: 'sair' }, services())).session;
    expect(session.status).toBe('completed');
  });

  it('não muta a sessão recebida', async () => {
    const f = flow({ s: { type: 'set', variable: 'x', value: 'novo' } });
    const session = start(f, { x: 'velho' });
    const snapshot = structuredClone(session);
    await runFlow(f, session, {}, services());
    expect(session).toEqual(snapshot);
  });

  it('resposta para sessão que não aguarda resposta lança SESSION_NOT_AWAITING', async () => {
    const f = flow({ fim: { type: 'end' } });
    const done = (await runFlow(f, start(f), {}, services())).session;
    await expect(runFlow(f, done, { reply: 'oi' }, services())).rejects.toMatchObject({
      code: 'SESSION_NOT_AWAITING',
    });
  });

  it('executar sem resposta uma sessão já pausada lança SESSION_NOT_AWAITING', async () => {
    const f = flow({ a: { type: 'ask', text: '?', saveAs: 'x' } });
    const paused = (await runFlow(f, start(f), {}, services())).session;
    await expect(runFlow(f, paused, {}, services())).rejects.toBeInstanceOf(AppError);
  });
});
