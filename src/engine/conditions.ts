import type { Comparison, Condition } from './flow-schema.ts';
import { render, type Variables } from './template.ts';

export function evaluate(condition: Condition, variables: Variables): boolean {
  if ('all' in condition) return condition.all.every((inner) => evaluate(inner, variables));
  if ('any' in condition) return condition.any.some((inner) => evaluate(inner, variables));
  return compare(condition, variables);
}

function compare({ var: name, op, value }: Comparison, variables: Variables): boolean {
  const left = Object.hasOwn(variables, name) ? variables[name] : undefined;
  const right = render(value ?? '', variables);

  switch (op) {
    case 'exists':
      return left !== undefined && left.trim() !== '';
    case 'eq':
      return normalize(left) === normalize(right);
    case 'neq':
      return normalize(left) !== normalize(right);
    case 'contains':
      return normalize(left).includes(normalize(right));
    case 'gt':
    case 'lt': {
      const a = toNumber(left);
      const b = toNumber(right);
      // Valor não numérico torna a comparação falsa, em vez de comparar texto silenciosamente.
      if (a === undefined || b === undefined) return false;
      return op === 'gt' ? a > b : a < b;
    }
  }
}

const normalize = (value: string | undefined): string => (value ?? '').trim().toLowerCase();

function toNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
}
