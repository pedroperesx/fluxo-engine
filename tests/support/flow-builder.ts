import { parseFlow, type Flow, type FlowInput } from '../../src/engine/flow-schema.ts';

/**
 * Monta um fluxo passando pela validação real — um teste nunca roda um fluxo que a API recusaria.
 * `start` padrão: o primeiro bloco declarado.
 */
export function flow(blocks: FlowInput['blocks'], overrides: Partial<Omit<FlowInput, 'blocks'>> = {}): Flow {
  const start = overrides.start ?? Object.keys(blocks)[0] ?? 'start';
  return parseFlow({ id: 'teste', name: 'Fluxo de teste', ...overrides, start, blocks }).flow;
}
