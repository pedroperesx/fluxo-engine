import { describe, expect, it } from 'vitest';
import { parseFlow, type FlowIssue } from '../../src/engine/flow-schema.ts';
import { AppError } from '../../src/shared/errors.ts';

const base = { id: 'teste', name: 'Teste' };

function issuesOf(input: unknown): FlowIssue[] {
  try {
    parseFlow(input);
  } catch (error) {
    if (error instanceof AppError && error.code === 'FLOW_INVALID') return error.details as FlowIssue[];
    throw error;
  }
  throw new Error('esperava FLOW_INVALID');
}

describe('parseFlow', () => {
  it('aceita um fluxo válido e aplica defaults', () => {
    const { flow, warnings } = parseFlow({
      ...base,
      start: 'a',
      blocks: {
        a: { type: 'webhook', url: 'https://exemplo.com', next: 'b' },
        b: { type: 'end' },
      },
    });
    expect(flow.variables).toEqual({});
    expect(flow.blocks.a).toMatchObject({ method: 'POST' });
    expect(warnings).toEqual([]);
  });

  it('rejeita bloco malformado apontando o caminho', () => {
    const issues = issuesOf({ ...base, start: 'a', blocks: { a: { type: 'ask', text: 'Nome?' } } });
    expect(issues).toContainEqual(expect.objectContaining({ path: 'blocks.a.saveAs' }));
  });

  it('rejeita tipo de bloco desconhecido', () => {
    const issues = issuesOf({ ...base, start: 'a', blocks: { a: { type: 'script', code: '1' } } });
    expect(issues[0]?.path).toBe('blocks.a.type');
  });

  it('rejeita campos extras (strict) para pegar erros de digitação', () => {
    const issues = issuesOf({ ...base, start: 'a', blocks: { a: { type: 'end', nxt: 'b' } } });
    expect(issues).toHaveLength(1);
  });

  it('rejeita start inexistente', () => {
    const issues = issuesOf({ ...base, start: 'x', blocks: { a: { type: 'end' } } });
    expect(issues).toContainEqual({ path: 'start', message: 'bloco inicial "x" não existe' });
  });

  it('lista todas as referências quebradas de uma vez, em todo tipo de saída', () => {
    const issues = issuesOf({
      ...base,
      start: 'a',
      blocks: {
        a: { type: 'message', text: 'oi', next: 'nao-existe-1' },
        b: {
          type: 'condition',
          branches: [{ when: { var: 'x', op: 'exists' }, next: 'nao-existe-2' }],
          else: 'nao-existe-3',
        },
        c: { type: 'webhook', url: 'https://e.com', next: 'a', onError: 'nao-existe-4' },
      },
    });
    expect(issues.map((issue) => issue.path)).toEqual([
      'blocks.a.next',
      'blocks.b.branches.0.next',
      'blocks.b.else',
      'blocks.c.onError',
    ]);
  });

  it('avisa (sem falhar) sobre blocos inalcançáveis', () => {
    const { warnings } = parseFlow({
      ...base,
      start: 'a',
      blocks: { a: { type: 'end' }, solto: { type: 'end' } },
    });
    expect(warnings).toEqual([{ path: 'blocks.solto', message: 'bloco inalcançável a partir do início' }]);
  });

  it('não trata chaves herdadas de Object como blocos existentes', () => {
    const issues = issuesOf({ ...base, start: 'toString', blocks: { a: { type: 'end' } } });
    expect(issues[0]?.path).toBe('start');
  });
});
