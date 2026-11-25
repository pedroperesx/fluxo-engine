import { describe, expect, it } from 'vitest';
import { InMemoryFlowRepository, InMemorySessionRepository } from '../../src/infrastructure/memory-repositories.ts';
import { ChatService } from '../../src/modules/chat/chat-service.ts';
import { KeyedQueue } from '../../src/modules/chat/session-queue.ts';
import { FakeHttpClient, FixedClock, SequentialIds } from '../support/fakes.ts';

function setup(http = new FakeHttpClient()) {
  const sessions = new InMemorySessionRepository();
  const service = new ChatService({
    flows: new InMemoryFlowRepository(),
    sessions,
    ids: new SequentialIds(),
    clock: new FixedClock(),
    httpClient: http,
  });
  return { service, sessions };
}

const contador = {
  id: 'contador',
  name: 'Contador',
  variables: { total: '0' },
  start: 'pergunta',
  blocks: {
    pergunta: { type: 'ask', text: 'Total: {{total}}. Mais um?', saveAs: 'ultimo', next: 'soma' },
    soma: { type: 'webhook', method: 'GET', url: 'https://contador.exemplo/{{total}}', saveAs: 'total', pick: 'proximo', next: 'pergunta' },
  },
};

describe('ChatService', () => {
  it('registra fluxo, inicia sessão com variáveis iniciais e persiste o estado', async () => {
    const { service, sessions } = setup();
    await service.registerFlow({
      id: 'oi',
      name: 'Oi',
      variables: { saudacao: 'Olá' },
      start: 'm',
      blocks: { m: { type: 'message', text: '{{saudacao}}, {{nome}}', next: 'a' }, a: { type: 'ask', text: '?', saveAs: 'x' } },
    });

    const turn = await service.startSession('oi', { nome: 'Ana' });

    expect(turn).toEqual({ sessionId: 'sessao-1', status: 'awaiting_reply', messages: [{ text: 'Olá, Ana' }, { text: '?' }] });
    expect(await sessions.get('sessao-1')).toMatchObject({ cursor: 'a', variables: { saudacao: 'Olá', nome: 'Ana' } });
  });

  it('reply retoma a sessão persistida', async () => {
    const { service } = setup();
    await service.registerFlow({ id: 'eco', name: 'Eco', start: 'a', blocks: { a: { type: 'ask', text: '?', saveAs: 'x', next: 'f' }, f: { type: 'end', text: 'você disse {{x}}' } } });
    const { sessionId } = await service.startSession('eco');

    const turn = await service.reply(sessionId, 'oi');

    expect(turn).toMatchObject({ status: 'completed', messages: [{ text: 'você disse oi' }] });
  });

  it('expõe o erro quando a sessão falha', async () => {
    const { service } = setup(new FakeHttpClient(new Error('timeout')));
    await service.registerFlow({ id: 'w', name: 'W', start: 'w', blocks: { w: { type: 'webhook', url: 'https://e.com' } } });
    const turn = await service.startSession('w');
    expect(turn).toMatchObject({ status: 'failed', error: { code: 'WEBHOOK_FAILED' } });
  });

  it.each([
    ['fluxo inexistente', (s: ChatService) => s.startSession('nao-existe'), 'FLOW_NOT_FOUND'],
    ['sessão inexistente', (s: ChatService) => s.reply('nao-existe', 'oi'), 'SESSION_NOT_FOUND'],
    ['fluxo duplicado', async (s: ChatService) => {
      const f = { id: 'dup', name: 'D', start: 'a', blocks: { a: { type: 'end' } } };
      await s.registerFlow(f);
      await s.registerFlow(f);
    }, 'FLOW_ALREADY_EXISTS'],
  ] as const)('%s → %s', async (_case, act, code) => {
    const { service } = setup();
    await expect(act(service)).rejects.toMatchObject({ code });
  });

  it('respostas simultâneas na mesma sessão são serializadas (nenhuma se perde)', async () => {
    // Cada resposta chama o webhook que devolve total+1. Em paralelo sem fila, as duas leriam
    // total=0 e o resultado final seria 1. Serializadas, o total chega a 2.
    const http = new FakeHttpClient({ status: 200, body: { proximo: '1' } }, { status: 200, body: { proximo: '2' } });
    const { service, sessions } = setup(http);
    await service.registerFlow(contador);
    const { sessionId } = await service.startSession('contador');

    const [primeira, segunda] = await Promise.all([service.reply(sessionId, 'sim'), service.reply(sessionId, 'sim')]);

    expect(primeira.messages).toEqual([{ text: 'Total: 1. Mais um?' }]);
    expect(segunda.messages).toEqual([{ text: 'Total: 2. Mais um?' }]);
    expect(http.requests.map((request) => request.url)).toEqual(['https://contador.exemplo/0', 'https://contador.exemplo/1']);
    expect((await sessions.get(sessionId))?.variables.total).toBe('2');
  });
});

describe('KeyedQueue', () => {
  it('uma tarefa que falha não bloqueia as seguintes e a fila se esvazia', async () => {
    const queue = new KeyedQueue();
    const falha = queue.run('k', async () => {
      throw new Error('boom');
    });
    const depois = queue.run('k', async () => 'ok');

    await expect(falha).rejects.toThrow('boom');
    await expect(depois).resolves.toBe('ok');
    await new Promise((resolve) => setImmediate(resolve));
    expect(queue.size).toBe(0);
  });

  it('chaves diferentes não esperam umas pelas outras', async () => {
    const queue = new KeyedQueue();
    const ordem: string[] = [];
    const portao = Promise.withResolvers<void>();
    const bloqueada = queue.run('a', () => portao.promise.then(() => void ordem.push('a')));
    await queue.run('b', async () => void ordem.push('b'));
    portao.resolve();
    await bloqueada;
    expect(ordem).toEqual(['b', 'a']);
  });
});
