import { AppError } from '../shared/errors.ts';
import { assertNever } from '../shared/assert-never.ts';
import { evaluate } from './conditions.ts';
import type { Block, Flow } from './flow-schema.ts';
import type { EngineServices } from './ports.ts';
import type { SessionState } from './session.ts';
import { render, renderDeep } from './template.ts';

/** Passos máximos por chamada de `runFlow`. Ciclos são permitidos, mas cada chamada precisa parar. */
export const MAX_STEPS = 100;
/** Webhooks máximos por chamada: evita que uma resposta do usuário dispare uma rajada de requisições. */
export const MAX_WEBHOOKS_PER_RUN = 10;
/** Tamanho máximo de uma variável. Impede que um `set` em ciclo (`{{x}}{{x}}`) esgote a memória. */
export const MAX_VARIABLE_LENGTH = 64 * 1024;

export type OutgoingMessage = { text: string; choices?: string[] };
export type TraceEntry = { blockId: string; type: Block['type']; detail?: string };
export type RunInput = { reply?: string };
export type RunResult = { session: SessionState; outbox: OutgoingMessage[]; trace: TraceEntry[] };

type StepOutcome = { kind: 'next'; next: string | null } | { kind: 'await' } | { kind: 'fail'; code: string; message: string };

/**
 * Executa o fluxo a partir do cursor da sessão até pausar num `ask`, terminar ou falhar.
 * Puro: não muta `session` e só toca o mundo externo via `services`.
 */
export async function runFlow(
  flow: Flow,
  session: SessionState,
  input: RunInput,
  services: EngineServices,
): Promise<RunResult> {
  const variables = { ...session.variables };
  const outbox: OutgoingMessage[] = [];
  const trace: TraceEntry[] = [];
  let cursor = session.cursor;
  const budget = { webhooks: 0 };

  const finish = (patch: Pick<SessionState, 'status' | 'cursor'> & { error?: NonNullable<SessionState['error']> }): RunResult => {
    // Um erro antigo nunca sobrevive a uma nova execução: só vale o `error` deste resultado.
    const { error: _previousError, ...base } = session;
    return {
      session: { ...base, ...patch, variables, updatedAt: services.clock.now().toISOString() },
      outbox,
      trace,
    };
  };

  if (input.reply !== undefined) {
    if (session.status !== 'awaiting_reply' || cursor === null) {
      throw new AppError('SESSION_NOT_AWAITING', `Sessão está "${session.status}" e não aguarda resposta`);
    }
    const ask = flow.blocks[cursor];
    if (ask?.type !== 'ask') {
      throw new AppError('INTERNAL', `Cursor "${cursor}" não aponta para um bloco ask`);
    }
    const accepted = acceptReply(ask, input.reply);
    if (accepted === undefined) {
      const choices = ask.choices ?? [];
      outbox.push({
        text: render(ask.retryText ?? `Não entendi. Responda com uma das opções: ${choices.join(', ')}.`, variables),
        choices,
      });
      trace.push({ blockId: cursor, type: 'ask', detail: 'resposta fora das opções' });
      return finish({ status: 'awaiting_reply', cursor });
    }
    variables[ask.saveAs] = accepted;
    trace.push({ blockId: cursor, type: 'ask', detail: 'resposta aceita' });
    cursor = ask.next ?? null;
  } else if (session.status !== 'running') {
    throw new AppError('SESSION_NOT_AWAITING', `Sessão está "${session.status}" e não pode ser executada`);
  }

  for (let steps = 0; cursor !== null; steps++) {
    if (steps >= MAX_STEPS) {
      return finish({
        status: 'failed',
        cursor: null,
        error: { code: 'FLOW_STEP_LIMIT', message: `Fluxo excedeu ${MAX_STEPS} passos sem pausar (provável ciclo)` },
      });
    }
    const block = flow.blocks[cursor];
    if (block === undefined) {
      return finish({
        status: 'failed',
        cursor: null,
        error: { code: 'INTERNAL', message: `Bloco "${cursor}" não existe no fluxo` },
      });
    }

    const entry: TraceEntry = { blockId: cursor, type: block.type };
    trace.push(entry);
    const outcome = await step(block, variables, outbox, entry, budget, services);

    if (outcome.kind === 'await') return finish({ status: 'awaiting_reply', cursor });
    if (outcome.kind === 'fail') {
      return finish({ status: 'failed', cursor: null, error: { code: outcome.code, message: outcome.message } });
    }
    cursor = outcome.next;
  }

  return finish({ status: 'completed', cursor: null });
}

async function step(
  block: Block,
  variables: Record<string, string>,
  outbox: OutgoingMessage[],
  entry: TraceEntry,
  budget: { webhooks: number },
  services: EngineServices,
): Promise<StepOutcome> {
  switch (block.type) {
    case 'message':
      outbox.push({ text: render(block.text, variables) });
      return { kind: 'next', next: block.next ?? null };

    case 'ask':
      outbox.push({
        text: render(block.text, variables),
        ...(block.choices ? { choices: block.choices } : {}),
      });
      return { kind: 'await' };

    case 'set': {
      const value = render(block.value, variables);
      if (value.length > MAX_VARIABLE_LENGTH) {
        return { kind: 'fail', code: 'VARIABLE_TOO_LARGE', message: `"${block.variable}" excederia ${MAX_VARIABLE_LENGTH} caracteres` };
      }
      variables[block.variable] = value;
      return { kind: 'next', next: block.next ?? null };
    }

    case 'condition': {
      const index = block.branches.findIndex((branch) => evaluate(branch.when, variables));
      entry.detail = index >= 0 ? `ramo ${index}` : 'else';
      return { kind: 'next', next: block.branches[index]?.next ?? block.else ?? null };
    }

    case 'webhook':
      if (budget.webhooks >= MAX_WEBHOOKS_PER_RUN) {
        return { kind: 'fail', code: 'WEBHOOK_LIMIT', message: `Mais de ${MAX_WEBHOOKS_PER_RUN} webhooks numa única chamada` };
      }
      budget.webhooks += 1;
      try {
        const response = await services.httpClient.request({
          method: block.method,
          url: render(block.url, variables, encodeURIComponent),
          headers: Object.fromEntries(
            Object.entries(block.headers ?? {}).map(([key, value]) => [key, render(value, variables)]),
          ),
          ...(block.body ? { body: renderDeep(block.body, variables) } : {}),
        });
        if (response.status >= 400) throw new Error(`status HTTP ${response.status}`);
        if (block.saveAs) {
          const value = stringify(pick(response.body, block.pick));
          if (value.length > MAX_VARIABLE_LENGTH) throw new Error(`resposta maior que ${MAX_VARIABLE_LENGTH} caracteres`);
          variables[block.saveAs] = value;
        }
        entry.detail = `status ${response.status}`;
        return { kind: 'next', next: block.next ?? null };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        entry.detail = `erro: ${message}`;
        if (block.onError) return { kind: 'next', next: block.onError };
        return { kind: 'fail', code: 'WEBHOOK_FAILED', message: `Webhook falhou: ${message}` };
      }

    case 'end':
      if (block.text) outbox.push({ text: render(block.text, variables) });
      return { kind: 'next', next: null };

    default:
      return assertNever(block);
  }
}

/** Devolve a resposta normalizada, ou `undefined` se ela não for uma das opções do `ask`. */
function acceptReply(ask: Extract<Block, { type: 'ask' }>, reply: string): string | undefined {
  const trimmed = reply.trim();
  if (!ask.choices) return trimmed;
  return ask.choices.find((choice) => choice.trim().toLowerCase() === trimmed.toLowerCase());
}

function pick(body: unknown, path: string | undefined): unknown {
  if (path === undefined) return body;
  let current: unknown = body;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key)) return undefined;
    current = Reflect.get(current, key) as unknown;
  }
  return current;
}

function stringify(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}
