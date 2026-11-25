import { describe, expect, it } from 'vitest';
import { evaluate } from '../../src/engine/conditions.ts';
import { render, renderDeep } from '../../src/engine/template.ts';

describe('render', () => {
  it('substitui variáveis, tolerando espaços', () => {
    expect(render('Oi {{nome}}, plano {{ plano }}', { nome: 'Ana', plano: 'pro' })).toBe('Oi Ana, plano pro');
  });

  it('variável ausente vira vazio', () => {
    expect(render('[{{nada}}]', {})).toBe('[]');
  });

  it('não avalia expressões nem acessa propriedades herdadas', () => {
    expect(render('{{ 1 + 1 }} {{constructor}}', {})).toBe('{{ 1 + 1 }} ');
  });

  it('renderiza strings aninhadas em objetos e arrays', () => {
    expect(renderDeep({ a: '{{x}}', b: [1, '{{x}}'], c: null }, { x: 'ok' })).toEqual({
      a: 'ok',
      b: [1, 'ok'],
      c: null,
    });
  });
});

describe('evaluate', () => {
  const vars = { plano: 'Pro', idade: '30', vazio: '  ', cidade: 'São Paulo' };

  it.each([
    [{ var: 'plano', op: 'eq', value: 'pro' }, true],
    [{ var: 'plano', op: 'neq', value: 'pro' }, false],
    [{ var: 'cidade', op: 'contains', value: 'paulo' }, true],
    [{ var: 'idade', op: 'gt', value: '18' }, true],
    [{ var: 'idade', op: 'lt', value: '18' }, false],
    [{ var: 'plano', op: 'exists' }, true],
    [{ var: 'vazio', op: 'exists' }, false],
    [{ var: 'inexistente', op: 'exists' }, false],
  ] as const)('%o → %s', (condition, expected) => {
    expect(evaluate(condition, vars)).toBe(expected);
  });

  it('comparação numérica com valor não numérico é falsa (não compara texto)', () => {
    expect(evaluate({ var: 'plano', op: 'gt', value: '1' }, vars)).toBe(false);
    expect(evaluate({ var: 'plano', op: 'lt', value: '1' }, vars)).toBe(false);
  });

  it('aceita vírgula decimal', () => {
    expect(evaluate({ var: 'n', op: 'gt', value: '1,5' }, { n: '2' })).toBe(true);
  });

  it('o lado direito também é template', () => {
    expect(evaluate({ var: 'a', op: 'eq', value: '{{b}}' }, { a: 'x', b: 'X' })).toBe(true);
  });

  it('combina all e any aninhados', () => {
    const condition = {
      all: [
        { var: 'plano', op: 'eq', value: 'pro' } as const,
        { any: [{ var: 'idade', op: 'lt', value: '18' } as const, { var: 'cidade', op: 'exists' } as const] },
      ],
    };
    expect(evaluate(condition, vars)).toBe(true);
  });
});
